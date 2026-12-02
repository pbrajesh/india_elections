import { Component, computed, effect, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { combineLatest, debounceTime, distinctUntilChanged, filter, map, of, switchMap, catchError, startWith } from 'rxjs';
import {
  ElectionsService, Result, ConstituencyDetail, SearchHit, AffidavitSummary, PartyRow, Meta,
} from './elections.service';
import { PcMap, MapPoint } from './map/pc-map';
import { SeatsChart } from './chart/seats-chart';
import { NO_DATA, OTHER_COLOR, PARTY_COLORS, RAMP, crore, num, ordinal, partyColor as pColor } from './party-colors';

type ColorBy = 'winner' | 'share' | 'margin' | 'turnout' | 'cases' | 'assets';
interface Klass { color: string; label: string; test: (v: number) => boolean; }

/** Fixed classes so colours mean the same thing in every election. */
const bins = (edges: number[], fmt: (v: number) => string): Klass[] =>
  RAMP.map((color, i) => {
    const lo = i === 0 ? -Infinity : edges[i - 1], hi = i === RAMP.length - 1 ? Infinity : edges[i];
    const label = i === 0 ? `under ${fmt(hi)}` : i === RAMP.length - 1 ? `${fmt(lo)} and over` : `${fmt(lo)}–${fmt(hi)}`;
    return { color, label, test: (v: number) => v >= lo && v < hi };
  });
const CLASSES: Record<Exclude<ColorBy, 'winner'>, Klass[]> = {
  share: bins([10, 20, 30, 40, 50, 60], v => v + '%'),
  margin: bins([2, 5, 10, 15, 20, 30], v => v + ' pts'),
  turnout: bins([45, 55, 60, 65, 70, 75], v => v + '%'),
  cases: [
    { color: RAMP[0], label: 'none', test: v => v === 0 }, { color: RAMP[2], label: '1', test: v => v === 1 },
    { color: RAMP[3], label: '2–3', test: v => v >= 2 && v <= 3 }, { color: RAMP[4], label: '4–5', test: v => v >= 4 && v <= 5 },
    { color: RAMP[5], label: '6–10', test: v => v >= 6 && v <= 10 }, { color: RAMP[6], label: 'over 10', test: v => v > 10 },
  ],
  assets: bins([1e6, 1e7, 5e7, 1e8, 2.5e8, 1e9], v => crore(v)),
};

@Component({
  selector: 'app-root',
  imports: [FormsModule, PcMap, SeatsChart],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  private api = inject(ElectionsService);
  protected readonly crore = crore;
  protected readonly num = num;
  protected readonly ordinal = ordinal;
  /** Party colour for the election on screen (or the given year). */
  protected partyColor = (p: string | null | undefined, y?: number) => pColor(p, y ?? this.year());

  // ---- filters -------------------------------------------------------------------
  protected year = signal(2024);
  protected stateCode = signal<string | null>(null);
  protected party = signal<string | null>(null);
  protected colorBy = signal<ColorBy>('winner');
  protected selectedId = signal<number | null>(null);
  protected showBorders = signal(true);
  protected seatQuery = signal('');
  protected searchQuery = signal('');

  // ---- data ------------------------------------------------------------------------
  protected meta = toSignal(this.api.meta().pipe(catchError(err => { this.error.set(this.msg(err)); return of(null as Meta | null); })));
  protected error = signal<string | null>(null);
  private year$ = toObservable(this.year);
  private state$ = toObservable(this.stateCode);
  private party$ = toObservable(this.party);

  protected results = toSignal(this.year$.pipe(switchMap(y => this.api.results(y).pipe(startWith(null)))), { initialValue: null });
  protected election = computed(() => this.meta()?.elections.find(e => e.year === this.year()) ?? null);
  protected boundarySet = computed(() => this.election()?.boundary_set ?? null);
  /** 1951-1971 have no boundaries: dots on the 1976 map. */
  protected pointsMode = computed(() => this.boundarySet() === null);
  protected topology = toSignal(toObservable(computed(() => this.boundarySet() ?? '1976')).pipe(
    distinctUntilChanged(), switchMap(s => this.api.boundaries(s))));

  protected partyRows = toSignal(combineLatest([this.year$, this.state$]).pipe(
    switchMap(([y, s]) => this.api.parties(y, s).pipe(startWith([] as PartyRow[])))), { initialValue: [] as PartyRow[] });
  private share = toSignal(combineLatest([this.year$, this.party$]).pipe(
    switchMap(([y, p]) => (p ? this.api.partyShare(y, p) : of([])))), { initialValue: [] });
  protected trend = toSignal(this.party$.pipe(switchMap(p => (p ? this.api.trend(p) : of([])))), { initialValue: [] });
  protected detail = toSignal(toObservable(this.selectedId).pipe(
    switchMap(id => (id ? this.api.constituency(id).pipe(catchError(() => of(null))) : of(null)))), { initialValue: null as ConstituencyDetail | null });
  protected hasAffidavits = computed(() => (this.meta()?.affidavitYears ?? []).includes(this.year()));
  protected affidavits = toSignal(combineLatest([this.year$, this.state$]).pipe(
    switchMap(([y, s]) => (y >= 2004 ? this.api.affidavits(y, s).pipe(catchError(() => of([]))) : of([] as AffidavitSummary[])))),
    { initialValue: [] as AffidavitSummary[] });
  protected searchHits = toSignal(toObservable(this.searchQuery).pipe(
    debounceTime(300), map(q => q.trim()), distinctUntilChanged(),
    switchMap(q => (q.length >= 3 ? this.api.search(q).pipe(catchError(() => of([]))) : of([] as SearchHit[])))), { initialValue: [] as SearchHit[] });

  // ---- derived ---------------------------------------------------------------------
  protected years = computed(() => (this.meta()?.elections ?? []).map(e => e.year));
  protected yearsAsc = computed(() => [...this.years()].reverse());
  protected states = computed(() => (this.meta()?.states ?? []).filter(s => s.year === this.year()));
  protected stateName = computed(() => this.states().find(s => s.state_code === this.stateCode())?.state_name ?? null);
  protected partyOptions = computed(() => this.partyRows().filter(p => p.won > 0 || p.vote_share >= 1));
  protected partyName = (p: string) => this.meta()?.parties.find(x => x.party === p)?.party_name ?? p;

  private byKey = computed(() => new Map((this.results() ?? []).filter(r => r.geo_key).map(r => [r.geo_key!, r])));
  private byId = computed(() => new Map((this.results() ?? []).map(r => [r.constituency_id, r])));
  private shareById = computed(() => new Map(this.share().map(s => [s.constituency_id, s])));
  protected selected = computed(() => this.byId().get(this.selectedId() ?? -1) ?? null);

  protected inView = computed(() => (this.results() ?? []).filter(r => !this.stateCode() || r.state_code === this.stateCode()));
  protected seatList = computed(() => {
    const q = this.seatQuery().trim().toLowerCase(), p = this.party();
    return this.inView().filter(r => (!p || r.winner_party === p) && (!q || r.pc_name.toLowerCase().includes(q) || (r.winner ?? '').toLowerCase().includes(q)));
  });
  protected located = computed(() => (this.results() ?? []).filter(r => (this.pointsMode() ? r.lat !== null : r.geo_key !== null)).length);

  protected colorOptions = computed(() => [
    { id: 'winner', label: 'Winning party' },
    { id: 'share', label: this.party() ? `${this.party()} vote share` : 'Winner’s vote share' },
    { id: 'margin', label: 'Victory margin (points)' },
    { id: 'turnout', label: 'Turnout' },
    ...(this.year() >= 2004 ? [{ id: 'cases', label: 'Winner’s criminal cases (affidavit)' }, { id: 'assets', label: 'Winner’s declared assets' }] : []),
  ] as { id: ColorBy; label: string }[]);

  private value(r: Result): number | null {
    switch (this.colorBy()) {
      case 'share': return this.party() ? this.shareById().get(r.constituency_id)?.vote_share ?? null : r.winner_share;
      case 'margin': return r.margin_pct;
      case 'turnout': return r.turnout;
      case 'cases': return r.winner_criminal_cases;
      case 'assets': return r.winner_assets;
      default: return null;
    }
  }
  private colorOf(r: Result | undefined): string {
    if (!r) return NO_DATA;
    const by = this.colorBy();
    if (by === 'winner') return pColor(r.winner_party, r.year);
    const v = this.value(r);
    if (v === null || v === undefined) return NO_DATA;
    return CLASSES[by].find(k => k.test(v))?.color ?? NO_DATA;
  }
  private isDim(r: Result | undefined): boolean {
    if (!r) return !!this.stateCode();
    if (this.stateCode() && r.state_code !== this.stateCode()) return true;
    return this.colorBy() === 'winner' && !!this.party() && r.winner_party !== this.party();
  }

  protected fill = computed(() => { const m = this.byKey(); this.colorBy(); this.shareById(); return (k: string) => this.colorOf(m.get(k)); });
  protected dim = computed(() => { const m = this.byKey(); this.stateCode(); this.party(); this.colorBy(); return (k: string) => this.isDim(m.get(k)); });
  protected tooltip = computed(() => { const m = this.byKey(); this.colorBy(); this.shareById(); return (k: string) => this.tipHtml(m.get(k)); });
  protected points = computed<MapPoint[] | null>(() => this.pointsMode()
    ? (this.results() ?? []).filter(r => r.lat !== null).map(r => ({ id: r.constituency_id, lat: r.lat!, lon: r.lon!, st: r.state_code }))
    : null);
  protected pointFill = computed(() => { const m = this.byId(); this.colorBy(); this.shareById(); return (id: number) => this.colorOf(m.get(id)); });
  protected pointDim = computed(() => { const m = this.byId(); this.stateCode(); this.party(); this.colorBy(); return (id: number) => this.isDim(m.get(id)); });
  protected pointTip = computed(() => { const m = this.byId(); this.colorBy(); this.shareById(); return (id: number) => this.tipHtml(m.get(id), true); });
  protected focus = computed(() => {
    const s = this.stateCode();
    if (!s) return null;
    const rows = (this.results() ?? []).filter(r => r.state_code === s);
    return this.pointsMode() ? { points: rows.map(r => r.constituency_id) } : { keys: rows.map(r => r.geo_key!).filter(Boolean) };
  });

  protected legend = computed(() => {
    const by = this.colorBy();
    if (by !== 'winner') {
      const unit = by === 'cases' ? 'Criminal cases declared by the winner' : by === 'assets' ? 'Assets declared by the winner'
        : by === 'share' ? (this.party() ? `${this.party()} share of valid votes` : 'Winner’s share of valid votes')
        : by === 'margin' ? 'Winner’s lead over the runner-up, percentage points of valid votes' : 'Turnout (voters as % of electors)';
      return { title: unit, items: [...CLASSES[by].map(k => ({ color: k.color, label: k.label })), { color: NO_DATA, label: by === 'share' && this.party() ? 'did not contest' : 'no data' }] };
    }
    const counts = new Map<string, number>();
    for (const r of this.inView()) counts.set(r.winner_party, (counts.get(r.winner_party) ?? 0) + 1);
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const named = sorted.filter(([p]) => PARTY_COLORS[p]).slice(0, 14);
    const shown = new Set(named.map(([p]) => p));
    const others = sorted.filter(([p]) => !shown.has(p)).reduce((s, [, n]) => s + n, 0);
    return {
      title: 'Winning party (constituencies in view)',
      items: [...named.map(([p, n]) => ({ color: this.partyColor(p), label: `${p} ${n}`, party: p })),
              ...(others ? [{ color: OTHER_COLOR, label: `Others ${others}` }] : [])],
    };
  });

  protected affAll = computed(() => this.affidavits().find(a => a.party === 'All') ?? null);
  protected affParties = computed(() => this.affidavits().filter(a => a.party !== 'All').slice(0, 10));

  constructor() {
    // Keep the state filter valid when the year changes (states differ before 1977).
    effect(() => {
      const st = this.stateCode(), states = this.states();
      if (st && states.length && !states.some(s => s.state_code === st)) this.stateCode.set(null);
    });
    // Affidavit colourings only exist for 2004 onwards.
    effect(() => {
      if (!this.hasAffidavits() && ['cases', 'assets'].includes(this.colorBy()) && this.meta()) this.colorBy.set('winner');
    });
  }

  // ---- actions -----------------------------------------------------------------------
  protected setYear(y: number) {
    const prev = this.selected();
    this.year.set(Number(y));
    if (!prev) { this.selectedId.set(null); return; }
    // carry the selection to the same seat (same state and name) in the new election, if it exists
    const sub = this.api.results(Number(y)).subscribe(rows => {
      const key = (s: string) => s.toUpperCase().replace(/\s*\((SC|ST)\)\s*$/, '').trim();
      const hit = rows.find(r => r.state_code === prev.state_code && key(r.pc_name) === key(prev.pc_name));
      this.selectedId.set(hit?.constituency_id ?? null);
      sub.unsubscribe();
    });
  }
  protected setParty(p: string | null) { this.party.set(p || null); }
  protected togglePartyFilter(p: string) { this.party.set(this.party() === p ? null : p); }
  protected selectKey(k: string) { const r = this.byKey().get(k); if (r) this.selectedId.set(r.constituency_id); }
  protected selectSeat(id: number) { this.selectedId.set(id); }
  protected goTo(hit: { constituency_id: number; cycle?: number; year?: number }) {
    this.year.set(hit.cycle ?? hit.year!);
    this.selectedId.set(hit.constituency_id);
    this.searchQuery.set('');
  }
  protected pickSeatByName(text: string) {
    const r = (this.results() ?? []).find(x => `${x.pc_name} (${x.state_name})` === text);
    if (r) { this.selectedId.set(r.constituency_id); this.seatQuery.set(''); }
  }
  protected seatLabel = (r: Result) => `${r.pc_name} (${r.state_name})`;

  protected downloadCsv() {
    const cols: (keyof Result)[] = ['year', 'state_name', 'pc_no', 'pc_name', 'reserved', 'winner', 'winner_party', 'winner_votes',
      'winner_share', 'runner_up', 'runner_up_party', 'runner_up_votes', 'margin_votes', 'margin_pct', 'electors', 'voters', 'turnout',
      'contestants', 'winner_criminal_cases', 'winner_assets', 'winner_education'];
    const esc = (v: unknown) => (v === null || v === undefined ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const csv = [cols.join(','), ...this.seatList().map(r => cols.map(c => esc(r[c])).join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `lok-sabha-${this.year()}${this.stateCode() ? '-' + this.stateName() : ''}${this.party() ? '-' + this.party() : ''}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // ---- formatting ----------------------------------------------------------------------
  private esc(s: string | null | undefined) { return (s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!); }
  private tipHtml(r: Result | undefined, approx = false): string {
    if (!r) return '<em>No result matched to this shape</em>';
    const by = this.colorBy();
    let extra = '';
    if (by === 'share' && this.party()) {
      const s = this.shareById().get(r.constituency_id);
      extra = `<br>${this.esc(this.party())}: ${s ? num(s.vote_share, 1) + '% (rank ' + s.rank + ')' : 'did not contest'}`;
    } else if (by === 'cases') extra = `<br>Winner’s criminal cases: ${r.winner_criminal_cases ?? 'no affidavit'}`;
    else if (by === 'assets') extra = `<br>Winner’s assets: ${r.winner_assets === null ? 'not given' : crore(r.winner_assets)}`;
    return `<strong>${this.esc(r.pc_name)}</strong> <span style="color:var(--muted)">${this.esc(r.state_name)}${r.reserved && r.reserved !== 'GEN' ? ' · ' + r.reserved : ''}</span><br>` +
      `<span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${pColor(r.winner_party, r.year)}"></span> ` +
      `${this.esc(r.winner)} (${this.esc(r.winner_party)}) ${r.uncontested ? 'unopposed' : num(r.winner_share, 1) + '%'}` +
      (r.runner_up ? `<br>Runner-up: ${this.esc(r.runner_up)} (${this.esc(r.runner_up_party)}) ${num(r.runner_up_share, 1)}%` : '') +
      (r.margin_votes !== null ? `<br>Margin: ${num(r.margin_votes)} votes (${num(r.margin_pct, 1)} pts)` : '') +
      (r.turnout !== null ? `<br>Turnout: ${num(r.turnout, 1)}%` : '') + extra +
      (approx ? '<br><span style="color:var(--muted)">Dot position is approximate (no boundary map for this election)</span>' : '');
  }
  private msg(err: { status?: number; error?: { error?: string }; message?: string }) {
    return err?.status === 0 || err?.status === 504
      ? 'Cannot reach the API. Start it with "npm start" in the api folder.'
      : `API error: ${err?.error?.error ?? err?.message ?? 'unknown'}`;
  }
}
