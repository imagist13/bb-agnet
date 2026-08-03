---
name: buckyball-debug
description: Systematically debug Buckyball simulation failures
version: 1.0.0
category: hardware-debug
tags:
  - buckyball
  - debugging
  - simulation
  - waveforms
requiredTools:
  - buckyball-dev
---

# Buckyball Simulation Debug Skill

Systematically debug Buckyball simulation failures using log analysis, waveform analysis, and common failure pattern matching.

## Debug Workflow

```
1. Analyze simulation logs
2. Identify failure type
3. Generate waveforms if needed
4. Check key signals
5. Apply fix
6. Re-verify
```

## Phase 1: Log Analysis

### 1.1 Locate Simulation Log

```
ls -t arch/log/ | head -1
cat arch/log/<timestamp>/stdout.log
cat arch/log/<timestamp>/bdb.log
```

### 1.2 Parse Trace Types

**ITRACE** - Instruction execution
**MTRACE** - Memory operations
**PMCTRACE** - Performance counters

## Phase 2: Identify Failure Type

| Pattern | Meaning |
|---------|---------|
| Functional Failure | Expected output mismatch |
| Timing Failure | Data available too early/late |
| Deadlock | Simulation hangs |

## Phase 3: Key Signal Checklist

- [ ] `cmdReq_valid && cmdReq_ready` (command handshake)
- [ ] `bankRead_resp_valid` (1 cycle after request)
- [ ] FSM state transitions
- [ ] `cmdResp_valid && cmdResp_ready` (completion)

## Common Fixes

### FSM Not Advancing
Check that state transition conditions are met.

### SRAM Latency Wrong
Remember: SRAM read has 1-cycle latency.

### Data Latching Issue
Latch command fields when `cmdReq.fire`.

## See Also

- `/buckyball-waveform` - Detailed waveform analysis
- `/buckyball-verify` - Verification workflow
