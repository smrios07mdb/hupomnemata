## ADDED Requirements

### Requirement: Breathing overlay drawn as a bloom
While a breathing session runs, the overlay on every display SHALL draw one bloom, hidden from assistive technology: a glow, an outer layer of eight petals at 0° to 315° in 45° steps, an inner layer of eight petals turned by a further 22.5°, and a bright core. The bloom SHALL open on the breath in and fold on the breath out, on a 10-second cycle that is fully open at 4 seconds. Every animation of the bloom SHALL take the same delay, computed from the session's start, so all displays breathe together. The words, the time left and Esc SHALL work as they do without the bloom.

#### Scenario: Session running
- **WHEN** a breathing session runs
- **THEN** each display shows one bloom with 16 petals, 8 in each layer, one glow and one core, with the words and the time left

#### Scenario: Displays in step
- **WHEN** the overlay windows of one session load at different moments
- **THEN** every bloom is at the same point of the cycle, fully open 4 seconds into it and folded at its end

#### Scenario: Reduced motion
- **WHEN** the system asks for reduced motion
- **THEN** the bloom stays open and still, and the words stay on Breathe in

#### Scenario: No session
- **WHEN** no breathing session runs
- **THEN** the overlay draws no bloom
