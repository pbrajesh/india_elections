import { Component, computed, input, output, signal } from '@angular/core';
import type { TrendRow } from '../elections.service';

const W = 340, H = 150, PAD = { l: 34, r: 8, t: 10, b: 22 };

/** Seats one party won at each general election: one bar per election, hover for seats and vote share. */
@Component({
  selector: 'app-seats-chart',
  template: `
    <svg [attr.viewBox]="'0 0 ' + W + ' ' + H" role="img" [attr.aria-label]="'Seats won by ' + party() + ' in each election'"
         (mouseleave)="hover.set(null)">
      @for (t of ticks(); track t.v) {
        <line class="grid" [attr.x1]="PAD.l" [attr.x2]="W - PAD.r" [attr.y1]="t.y" [attr.y2]="t.y" />
        <text class="axis" [attr.x]="PAD.l - 5" [attr.y]="t.y" text-anchor="end" dy="0.32em">{{ t.v }}</text>
      }
      @for (b of bars(); track b.year) {
        <path class="bar" [attr.d]="b.d" [attr.fill]="color()" [class.hl]="b.year === year()" />
        @if (b.label) { <text class="axis" [attr.x]="b.cx" [attr.y]="H - 6" text-anchor="middle">{{ b.year }}</text> }
        <rect class="hit" [attr.x]="b.x - 1" [attr.y]="PAD.t" [attr.width]="b.w + 2" [attr.height]="H - PAD.t - PAD.b"
              (mouseenter)="hover.set(b)" (click)="pick.emit(b.year)" />
      }
    </svg>
    <div class="readout">
      @if (hover(); as h) { <strong>{{ h.year }}</strong>: {{ h.won }} seats, {{ h.share }}% of votes }
      @else { <span class="muted">Hover a bar for seats and vote share; click to show that election.</span> }
    </div>`,
  styles: `
    svg { width: 100%; height: auto; display: block; }
    .grid { stroke: var(--grid); stroke-width: 1; }
    .axis { fill: var(--muted); font-size: 10px; }
    .bar { opacity: 0.75; } .bar.hl { opacity: 1; stroke: var(--text); stroke-width: 1.5; }
    .hit { fill: transparent; cursor: pointer; }
    .readout { font-size: 12px; min-height: 18px; margin-top: 2px; }
    .muted { color: var(--muted); }`,
})
export class SeatsChart {
  data = input.required<TrendRow[]>();
  years = input.required<number[]>();      // every election, ascending
  party = input('');
  color = input('#2370cd');
  year = input<number | null>(null);
  pick = output<number>();
  protected readonly W = W; protected readonly H = H; protected readonly PAD = PAD;
  protected hover = signal<{ year: number; won: number; share: number } | null>(null);

  private max = computed(() => {
    const m = Math.max(10, ...this.data().map(d => d.won));
    const step = m > 200 ? 100 : m > 80 ? 50 : m > 30 ? 10 : 5;
    return Math.ceil(m / step) * step;
  });
  protected ticks = computed(() => {
    const m = this.max(), step = m > 200 ? 100 : m > 80 ? 50 : m > 30 ? 10 : 5;
    const out = [];
    for (let v = 0; v <= m; v += step) out.push({ v, y: this.y(v) });
    return out;
  });
  private y(v: number) { return H - PAD.b - (v / this.max()) * (H - PAD.t - PAD.b); }
  protected bars = computed(() => {
    const ys = this.years(), byYear = new Map(this.data().map(d => [d.year, d]));
    const slot = (W - PAD.l - PAD.r) / ys.length, w = Math.max(3, slot - 4);
    return ys.map((year, i) => {
      const d = byYear.get(year), won = d?.won ?? 0;
      const x = PAD.l + i * slot + (slot - w) / 2, y = this.y(won), base = this.y(0), r = Math.min(4, w / 2, base - y);
      // rounded data end, square at the baseline
      const dPath = won > 0
        ? `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${base}Z` : '';
      return { year, won, share: d?.vote_share ?? 0, x, w, cx: x + w / 2, d: dPath, label: i % 3 === 0 || i === ys.length - 1 };
    });
  });
}
