---
name: buckyball-optimize
description: Analyze and optimize latency and area for RTL modules
version: 1.0.0
category: hardware-optimization
tags:
  - buckyball
  - optimization
  - ppa
  - yosys
requiredTools:
  - buckyball-dev
---

# Buckyball RTL Optimization Skill

Analyze and optimize latency and area for any RTL module using PPA reports and waveform analysis.

## Optimization Targets

- Ball operators
- Memory Frontend (MemFrontend)
- BBus interconnect
- GlobalROB
- Any custom RTL module

## Phase 1: Generate PPA Report

### 1.1 Run Yosys Synthesis

```
bbdev_yosys_synth(chip="<chip>", top="<top_module>")
```

### 1.2 Analyze Area Report

```
cat bbdev/api/steps/yosys/log/hierarchy_report.txt
cat bbdev/api/steps/yosys/log/area_report.txt
```

### 1.3 Analyze Timing Report

```
cat bbdev/api/steps/yosys/log/timing_report.txt
```

## Phase 2: Identify Bottlenecks

### 2.1 Area Bottlenecks

Look for modules with high cell count in `hierarchy_report.txt`:

| Module Type | Typical Issues |
|-------------|----------------|
| Large muxes | Unoptimized multiplexing |
| Excessive registers | Unnecessary pipelining |
| Wide comparators | Poor encoding |
| Many memories | Bank conflicts |

### 2.2 Timing Bottlenecks

Look for negative slack in `timing_report.txt`:

| Path Type | Typical Issues |
|-----------|----------------|
| Long combinational | Unoptimized logic |
| Multi-cycle | State machine overhead |
| Memory access | Bank conflict stalls |

## Phase 3: Latency Optimization

### 3.1 FSM State Reduction

Reduce number of cycles per operation.

### 3.2 Parallel Access

Reduce memory access cycles.

### 3.3 Pipelining

For throughput optimization.

## Phase 4: Area Optimization

### 4.1 Resource Sharing

Share hardware across operations.

### 4.2 Width Reduction

Reduce bit widths where possible.

### 4.3 Memory Optimization

Optimize SRAM bank usage.

## Phase 5: Verify Optimization

### 5.1 Re-run Synthesis

```
bbdev_yosys_synth(chip="<chip>", top="<top_module>")
```

### 5.2 Compare Metrics

| Metric | Before | After | Delta |
|--------|--------|-------|-------|
| Area ( LUT4) | X | Y | Z% |
| Frequency (MHz) | A | B | C% |
| Latency (cycles) | P | Q | R% |

### 5.3 Re-run Simulation

```
bbdev_bebop_verilator_run(
  binary="<chip>_<name>_test-singlecore-baremetal",
  config="sims.verilator.BuckyballToyVerilatorConfig",
  pmctrace=true
)
```

## Optimization Principles

1. **Profile first**: Use PMC traces to identify hot spots
2. **Critical path first**: Focus on timing-critical paths
3. **Area Budget**: Keep total area within target
4. **Maintain correctness**: Don't sacrifice correctness for speed
5. **Incremental**: Make one change at a time

## See Also

- `/buckyball-verify` - Verification workflow
- `/buckyball-debug` - Debugging issues
- `/buckyball-waveform` - Waveform analysis
