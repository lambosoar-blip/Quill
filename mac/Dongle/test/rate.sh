#!/bin/bash
# rate.sh <patched driver source>: the transmit rate against a pretend radio, and the frames that carry it.
set -e
S=$1; T=$(mktemp -d)
cat > "$T/t.c" <<'C'
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "r88e_rate.h"
#include "rtw/RTL8192CDataPath.h"
#define EXPECT(x) do { if (!(x)) { printf("FAIL line %d: %s\n", __LINE__, #x); exit(1); } } while (0)
/* Frames at or below `good` arrive nearly always; each step above fails far more often. */
static int last(struct r88e_rate *r, int good, int signal, int reports) {
	int i, f, t, sum = 0;
	for (i = 0; i < reports; i++) {
		unsigned n[6] = { 0 }; uint8_t b[8] = { 0 };
		int bad = r->now <= good ? 4 : r->now == good + 1 ? 45 : 90;
		for (f = 0; f < 120; f++) {
			for (t = 0; t < 5 && rand() % 100 < bad; t++) ;
			n[t]++;
		}
		b[0] = n[0]; for (t = 1; t < 6; t++) b[t + 1] = n[t];
		r88e_rate_report(r, b, signal);
		if (i >= reports - 100) sum += r->now;
	}
	return sum / 100;
}
static uint32_t word(const uint8_t *p) { return p[0] | p[1] << 8 | p[2] << 16 | (uint32_t)p[3] << 24; }
int main(void) {
	struct r88e_rate r; uint8_t d[32], lostall[8] = { 0, 0, 0, 0, 0, 0, 40, 0 }, none[8] = { 0 };
	int good, i, got;
	for (good = 12; good <= 19; good++) {
		r88e_rate_start(&r, 0xfffff, 1); EXPECT(r.now == 15);
		got = last(&r, good, 26, 400);
		printf("best possible MCS%d, chosen on average MCS%d\n", good - 12, got - 12);
		EXPECT(got >= good - 1 && got <= good + 1);
	}
	/* Falls back to 1 Mb/s when nothing gets through, skipping 54M, and comes back. */
	for (i = 0; i < 60; i++) { r88e_rate_report(&r, lostall, 20); EXPECT(r.now >= 12 || r.now == 4 || r.now == 2 || r.now == 0); }
	EXPECT(r.now == 0); EXPECT(last(&r, 16, 30, 600) >= 15);
	i = r.now; EXPECT(!r88e_rate_report(&r, none, 30) && r.now == i);
	/* Old router, one rate, and no link. */
	r88e_rate_start(&r, 0xf, 0); EXPECT(r.now == 3); EXPECT(last(&r, 3, 40, 200) == 3); EXPECT(!r.sgi);
	r88e_rate_start(&r, 1 << 19, 0); EXPECT(r.now == 19); for (i = 0; i < 9; i++) r88e_rate_report(&r, lostall, 20); EXPECT(r.now == 19);
	r88e_rate_start(&r, 0, 1); EXPECT(!r.ready && !r88e_rate_report(&r, lostall, 20));

	rtw_92e_tx_options o; memset(&o, 0, sizeof o);
	o.data = 1; o.firmware_rate = 1; o.rate = 19; o.sequence = 5;
	EXPECT(rtw_92c_make_tx_descriptor(200, &o, d)); EXPECT(!(word(d + 16) & 0x100));
	EXPECT(rtw_88e_tx_host_rate(14, 1, d));
	EXPECT(word(d + 16) & 0x100); EXPECT((word(d + 20) & 0x7f) == (14 | 0x40)); EXPECT((word(d + 20) & 0x1ff00) == 0x1ff00);
	EXPECT(rtw_88e_tx_host_rate(4, 1, d)); EXPECT((word(d + 20) & 0x7f) == 4); EXPECT(!rtw_88e_tx_host_rate(20, 0, d));
	{ uint16_t x = 0; for (i = 0; i < 32; i += 2) x ^= d[i] | d[i + 1] << 8; EXPECT(x == 0); }

	/* A periodic report (length 16, stations 0 and 1) between two beacons-to-be. */
	{ uint8_t u[128] = { 0 }; rtw_rx_iterator it; rtw_92c_rx_frame f;
	  u[0] = 16; u[1] = 0x02; u[13] = 0x80; u[16] = 1; u[24] = 7;
	  rtw_rx_iterator_init(&it, u, sizeof u);
	  EXPECT(rtw_92c_rx_next(&it, 1, &f) == RTW_PACKETS_OK); EXPECT(f.report_type == 2);
	  EXPECT(f.packet.mpdu_length == 16 && f.packet.mpdu[0] == 7 && (f.packet.mpdu[-8] & 1)); }
	puts("RATE GOOD"); return 0;
}
C
cc -Wall -Wno-unused-const-variable -I"$S/Stack/rtwn" -I"$S/Headers" -o "$T/t" "$T/t.c" "$S/Core/RTL8192CDataPath.c" $(ls "$S"/Core/*Packets*.c 2>/dev/null) && "$T/t"
