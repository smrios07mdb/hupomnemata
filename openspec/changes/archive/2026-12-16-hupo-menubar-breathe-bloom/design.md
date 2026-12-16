# Design

- Markup and CSS only: no dependency, image, canvas or WebGL. Sixteen petals, each in an arm that holds its fixed rotation, so the petal animates only its distance from the centre and its layer only scale and turn.
- Every animation is `10s ease-in-out infinite`, peaks at 40% and takes `--bo-delay`. No staggered delays, so one number keeps all displays together.
- Violet and blue are the existing `--calm` and `--break`; rose, the opacities, the blend mode and the veil's lift are tokens with a light and a dark value. Dark blends petals with `screen`, light with `normal`.
- The base styles are the open bloom, so reduced motion needs only `animation: none`.
- The reminder panel's `.mb-med-orb` and `mb-breathe` stay as they are.
