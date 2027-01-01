#!/bin/bash
# gain.sh <patched driver source>: runs the two new register functions against a pretend chip.
set -e
S=$1/Stack/rtwn; T=$(mktemp -d)
{ cat <<'C'
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#define MS(v,f) (((v) & f##_M) >> f##_S)
#define RW(v,f,n) (((v) & ~f##_M) | (((uint32_t)(n) << f##_S) & f##_M))
#define R92C_OFDM0_AGCCORE1(c) (0xc50 + (c) * 8)
#define R92C_OFDM0_AGCCORE1_GAIN_M 0x7f
#define R92C_OFDM0_AGCCORE1_GAIN_S 0
struct rtwn_softc { int avg_pwdb; uint8_t gain_now; unsigned gain_noise; int core_error; };
static uint32_t regs[0x1000];
static uint32_t rtwn_bb_read(struct rtwn_softc *s, int r) { (void)s; return regs[r]; }
static void rtwn_bb_write(struct rtwn_softc *s, int r, uint32_t v) { (void)s; regs[r] = v; }
static int rtwn_io_error(struct rtwn_softc *s) { return s->core_error; }
C
cat "$S/r88e_gain.h"
sed -n '/^\/\* Counts false alarms since/,/^rtwn_calib/p' "$S/rtwn.cpp" | sed '$d' | sed '$d'
cat <<'C'
#define EXPECT(x) do { if (!(x)) { printf("FAIL line: %s (gain %x)\n", #x, regs[0xc50] & 0x7f); exit(1); } } while (0)
int main(void) {
	struct rtwn_softc s = { .avg_pwdb = 26 };
	int i;
	regs[0xc50] = 0x69553432; regs[0xa08] = 0x8ccd8300; regs[0xc00] = 0x48071d40;
	regs[0xd00] = 0x740; regs[0xa2c] = 0x00d30000; regs[0xc0c] = 0x03a05611;
	/* The Air's signal: down from 0x32 to within Linux's ceiling at once, then to the floor. */
	rtwn_r88e_gain(&s); EXPECT((regs[0xc50] & 0x7f) == 0x2e);
	for (i = 0; i < 20; i++) rtwn_r88e_gain(&s);
	EXPECT(regs[0xc50] == 0x6955341e);
	EXPECT(regs[0xa08] == 0x8ccd8300);
	/* The other registers come back as they were, with counting switched on. */
	EXPECT(regs[0xc00] == 0x48071d40); EXPECT(regs[0xd00] == 0x740);
	EXPECT(regs[0xc0c] == 0x03a05611); EXPECT(regs[0xa2c] == 0x00d3a000);
	/* Noise raises it, never above signal + 20. */
	regs[0xda4] = 0x500;
	for (i = 0; i < 20; i++) rtwn_r88e_gain(&s);
	EXPECT((regs[0xc50] & 0x7f) == 46); EXPECT(s.gain_noise == 0x500);
	/* Very weak: more sensitive to old-style frames. */
	s.avg_pwdb = 20; regs[0xda4] = 0; rtwn_r88e_gain(&s); EXPECT(((regs[0xa08] >> 16) & 0xff) == 0x83);
	/* Beside the router: at least 0x32 as before. */
	s.avg_pwdb = 70; for (i = 0; i < 20; i++) rtwn_r88e_gain(&s);
	EXPECT((regs[0xc50] & 0x7f) == 0x32); EXPECT(((regs[0xa08] >> 16) & 0xff) == 0xcd);
	/* No signal known yet, or the dongle is gone: gain untouched. */
	s.avg_pwdb = -1; regs[0xc50] = 0x69553420; rtwn_r88e_gain(&s); EXPECT(regs[0xc50] == 0x69553420);
	s.avg_pwdb = 26; s.core_error = 1; regs[0xda4] = 0x900; rtwn_r88e_gain(&s); EXPECT(regs[0xc50] == 0x69553420);
	puts("GAIN GOOD"); return 0;
}
C
} > "$T/t.c"
cc -Wall -Werror -o "$T/t" "$T/t.c" && "$T/t"
