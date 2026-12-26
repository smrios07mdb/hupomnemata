package sync

// Hupomnemata only: block_group is declared by init in hupo_blockgroup.go.

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"reflect"
	"strings"
	"testing"

	"github.com/OpenTodoApp/opentodo/internal/e2ee"
)

// schema_fixture_test.go leaves block_group out of the shared fixture, so
// this test pins its whole entry: every field, kind and default.
func TestHupoBlockGroupDeclaredAtRuntime(t *testing.T) {
	want := map[string]Field{
		"name":                {Kind: kString, Default: `""`},
		"domains":             {Kind: kStringList, Default: `[]`},
		"enabled":             {Kind: kBool, Default: `true`},
		"block_in_focus":      {Kind: kBool, Default: `false`},
		"block_on_schedule":   {Kind: kBool, Default: `false`},
		"daily_limit_on":      {Kind: kBool, Default: `false`},
		"schedule_days":       {Kind: kWeekdays, Default: `"1,2,3,4,5"`},
		"schedule_from":       {Kind: kClock, Default: `"09:00"`},
		"schedule_to":         {Kind: kClock, Default: `"17:00"`},
		"daily_limit_minutes": {Kind: kPositiveInt, Default: `30`},
		"position":            {Kind: kNumber, Default: `0`},
		"created_at":          {Kind: kNumber, Default: `0`},
		"updated_at":          {Kind: kNumber, Default: `0`},
		"deleted_at":          {Kind: kNullableNumber, Default: `null`},
	}
	fields := Schema["block_group"]
	if !reflect.DeepEqual(fields, want) {
		t.Errorf("Schema[block_group] = %v, want %v", fields, want)
	}
	// No content field: the menu bar cannot encrypt (plain text, like themes).
	if cf, ok := e2ee.ContentFields["block_group"]; ok {
		t.Errorf("block_group has content fields %v", cf)
	}
	if cp, ok := e2ee.ContentPrefixes["block_group"]; ok {
		t.Errorf("block_group has content prefixes %v", cp)
	}
	if fp, ok := FieldPrefixes["block_group"]; ok {
		t.Errorf("block_group has field prefixes %v", fp)
	}
	if Plural[BlockGroupPlural] != "block_group" {
		t.Errorf("Plural[%q] = %q", BlockGroupPlural, Plural[BlockGroupPlural])
	}
	if err := Validate(Op{ID: "o1", Entity: "block_group", EntityID: "g1", Field: "domains", Value: []byte(`["x.com"]`), TS: 1, Device: "d"}); err != nil {
		t.Errorf("a block_group op is refused: %v", err)
	}
}

// Package-level variables are initialized, and other files' init functions
// run, before or regardless of hupo_blockgroup.go's init: any of them that
// reads Schema or Plural would miss block_group. There must be none.
func TestHupoBlockGroupNothingCopiesSchemaBeforeInit(t *testing.T) {
	entries, err := os.ReadDir(".")
	if err != nil {
		t.Fatal(err)
	}
	fset := token.NewFileSet()
	reads := func(n ast.Node) bool {
		found := false
		ast.Inspect(n, func(n ast.Node) bool {
			if id, ok := n.(*ast.Ident); ok && (id.Name == "Schema" || id.Name == "Plural") {
				found = true
			}
			return !found
		})
		return found
	}
	for _, e := range entries {
		name := e.Name()
		if !strings.HasSuffix(name, ".go") || strings.HasSuffix(name, "_test.go") || name == "hupo_blockgroup.go" {
			continue
		}
		f, err := parser.ParseFile(fset, name, nil, 0)
		if err != nil {
			t.Fatal(err)
		}
		for _, d := range f.Decls {
			switch d := d.(type) {
			case *ast.GenDecl:
				if d.Tok != token.VAR {
					continue
				}
				for _, s := range d.Specs {
					vs := s.(*ast.ValueSpec)
					for _, v := range vs.Values {
						if reads(v) && vs.Names[0].Name != "Schema" && vs.Names[0].Name != "Plural" {
							t.Errorf("%s: package variable %s reads Schema or Plural before init", fset.Position(vs.Pos()), vs.Names[0].Name)
						}
					}
				}
			case *ast.FuncDecl:
				if d.Name.Name == "init" && d.Recv == nil && reads(d.Body) {
					t.Errorf("%s: an init reads Schema or Plural", fset.Position(d.Pos()))
				}
			}
		}
	}
}
