---
name: buckyball-waveform
description: Analyze VCD/FST waveforms for cycle-level timing analysis
version: 1.0.0
category: hardware-analysis
tags:
  - buckyball
  - waveform
  - vcd
  - timing
  - debugging
requiredTools:
  - buckyball-dev
---

# Buckyball Waveform Analysis Skill

Use waveform-mcp tools to analyze VCD/FST waveforms and inspect Buckyball signal timing.

## Prerequisites

- Waveform file generated: `arch/log/<timestamp>/sim.vcd` or `sim.fst`
- waveform-mcp tools available

## Generating Waveforms

### Generate VCD Waveform

```
bbdev_bebop_verilator_run(
  binary="<chip>_<name>_test-singlecore-baremetal",
  config="sims.verilator.BuckyballToyVerilatorConfig",
  no_wave=false
)
```

Output: `arch/log/<timestamp>/sim.vcd`

## Key Signals to Inspect

### Ball Interface Signals

| Signal | Type | Description |
|--------|------|-------------|
| `cmdReq_valid` | Input | Command request valid |
| `cmdReq_ready` | Output | Command request ready |
| `cmdResp_valid` | Output | Command response valid |
| `status_idle` | Output | Ball is idle |
| `status_running` | Output | Ball is running |

### SRAM Signals

| Signal | Type | Description |
|--------|------|-------------|
| `bankRead_req_valid` | Output | Read request valid |
| `bankRead_resp_valid` | Input | Read response valid (1 cycle after request) |
| `bankWrite_req_valid` | Output | Write request valid |

## Timing Analysis

### Command Handshake

```
Cycle N:   cmdReq_valid=1, cmdReq_ready=1
           → cmdReq.fire = 1
           
Cycle N+1: cmdReq_valid=0
           → FSM transitions
```

### SRAM Read Timing (1-cycle latency)

```
Cycle M:   bankRead_req_valid=1, bankRead_req_ready=1
           
Cycle M+1: bankRead_resp_valid=1
           bankRead_resp_data=<data>
```

### FSM State Transitions

```
Cycle 0: state=sIdle
Cycle 1: cmdReq.fire → state=sRead
Cycle 2: state=sCompute
Cycle 3: state=sWrite
Cycle 4: cmdResp.valid=1 → state=sIdle
```

## Common Waveform Patterns

### Correct Operation

```
cmdReq  ───┐     ┌──────────────────────────────
           └─────┘                             

cmdResp                      ┌──────────────────┐
                             └──────────────────┘

state    IDLE──READ──COMPUTE──WRITE──IDLE─────
```

### Timing Violation (response too early)

```
bankRd   ──────────────────────────────────────
          ───req─────────────resp (WRONG!)
```

### Deadlock (no state transition)

```
cmdReq  ───┐
           └───── (stays high, no response)

state    IDLE (stuck)
```

## Debugging with Waveforms

### FSM Debug
1. Find `state` signal in hierarchy
2. Check state transitions match FSM definition
3. Verify conditions for each transition

### Data Path Debug
1. Trace input data through Ball
2. Check intermediate values
3. Verify output matches expected

### Timing Debug
1. Measure cycle-to-cycle delays
2. Check setup/hold times
3. Verify clock relationships

## Best Practices

1. **Reduce waveform size**: Only dump signals of interest
2. **Use FST**: Faster and smaller than VCD
3. **Incremental analysis**: Focus on failure region
4. **Document findings**: Capture screenshots of key timing

## See Also

- `/buckyball-debug` - Debugging workflow
- `/buckyball-verify` - Verification workflow
- `/buckyball-optimize` - Optimization techniques
