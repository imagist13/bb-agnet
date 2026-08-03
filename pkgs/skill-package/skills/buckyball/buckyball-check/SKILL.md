---
name: buckyball-check
description: Validate and auto-fix Buckyball Ball registration consistency
version: 1.0.0
category: hardware-validation
tags:
  - buckyball
  - validation
  - registration
requiredTools:
  - buckyball-dev
---

# Buckyball Registration Check Skill

Statically validate Buckyball Ball registration consistency and optionally auto-fix mismatches.

## Invariants Validated

When modifying or adding Ball registration, these invariants must hold:

1. **ballNum invariant**: `ballNum` equals `ballIdMappings` array length
2. **ballId continuity**: `ballId` values are strictly `0, 1, 2, ...` with no gaps or duplicates
3. **Name uniqueness**: `ballName` values are unique across all entries
4. **funct7 uniqueness**: `funct7` values are unique
5. **ISA validity**: Each `ballISA.bid` exists in `ballIdMappings`, and every ball has at least one ISA entry
6. **Config paths**: Relative `config=` paths resolve to existing files (when present)
7. **Bandwidth validity**: `inBW` and `outBW` are positive integers

## Usage

### Validate Registration

```
validate(chip="toy", balldomain=null)
```

Or specify a specific balldomain file:

```
validate(chip="toy", balldomain="full")
```

### Output Format

```json
{
  "passed": true,
  "success": true,
  "failure": false,
  "invariants": [
    { "name": "ballNum", "passed": true },
    { "name": "ballId_continuity", "passed": true },
    { "name": "name_uniqueness", "passed": true },
    { "name": "funct7_uniqueness", "passed": true },
    { "name": "isa_validity", "passed": true },
    { "name": "config_paths", "passed": true },
    { "name": "bandwidth_validity", "passed": true }
  ]
}
```

## Common Issues

### ballNum Mismatch

```toml
# Wrong
ballNum = 5
[[ballIdMappings]]
# ... 7 entries ...

# Correct
ballNum = 7
```

### ballId Gap

```toml
# Wrong
ballId = 0
ballId = 1
ballId = 3  # Gap!

# Correct
ballId = 0
ballId = 1
ballId = 2
```

## When to Run

Always run after:
1. Adding a new Ball
2. Modifying existing Ball configuration
3. Reordering Balls in the TOML
4. Before running simulations

## See Also

- `/buckyball-ball` - Creating new Balls
- `/buckyball-verify` - Functional verification
