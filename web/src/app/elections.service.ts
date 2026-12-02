import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, shareReplay } from 'rxjs';
import type { Topology } from 'topojson-specification';

export interface Election { year: number; lok_sabha: number; boundary_set: string | null; delimitation: string; seats: number; candidates: number; turnout: number; }
export interface StateYear { year: number; state_code: string; state_name: string; seats: number; }
export interface PartyInfo { party: string; party_name: string | null; family: string; seats_all_time: number; }
export interface Meta { elections: Election[]; states: StateYear[]; parties: PartyInfo[]; affidavitYears: number[]; }
export interface Result {
  constituency_id: number; year: number; state_code: string; state_name: string; pc_no: number; pc_name: string;
  reserved: string | null; seats: number; electors: number | null; voters: number | null; turnout: number | null;
  contestants: number; nota_votes: number | null;
  winner_id: number; winner: string; winner_party: string; winner_family: string; winner_votes: number; winner_share: number;
  uncontested: boolean; runner_up: string | null; runner_up_party: string | null; runner_up_votes: number | null;
  runner_up_share: number | null; margin_votes: number | null; margin_pct: number | null;
  boundary_set: string | null; geo_key: string | null; lat: number | null; lon: number | null;
  winner_criminal_cases: number | null; winner_assets: number | null; winner_education: string | null;
}
export interface PartyRow { party: string; family: string; contested: number; won: number; votes: number; vote_share: number; seat_share?: number; }
export interface PartyShare { constituency_id: number; vote_share: number; rank: number; won: boolean; }
export interface TrendRow { year: number; party: string; won: number; vote_share: number; }
export interface CandidateRow {
  candidate_id: number; candidate_name: string; sex: string | null; age: number | null; category: string | null;
  party: string; party_name: string | null; votes: number; postal_votes: number | null; vote_share: number; rank: number;
  won: boolean; uncontested: boolean; affidavit_id: number | null; education: string | null; criminal_cases: number | null;
  assets: number | null; liabilities: number | null; net_worth: number | null;
}
export interface HistoryRow { constituency_id: number; year: number; pc_name: string; winner: string; winner_party: string; winner_share: number; margin_pct: number | null; turnout: number | null; }
export interface ConstituencyDetail extends Result {
  lok_sabha: number; delimitation: string; state_raw: string; geo_match: string | null; point_source: string | null;
  source_url: string | null; map_name: string | null; map_area_sq_km: number | null; valid_votes: number | null;
  candidates: CandidateRow[]; history: HistoryRow[];
}
export interface AffidavitSummary {
  party: string; candidates: number; winners: number; with_cases: number; winners_with_cases: number;
  median_assets: number | null; median_assets_winners: number | null; with_assets: number;
}
export interface SearchHit { candidate_id: number; candidate_name: string; party: string; year: number; won: boolean; votes: number; constituency_id: number; cycle: number; state_name: string; pc_name: string; }

@Injectable({ providedIn: 'root' })
export class ElectionsService {
  private http = inject(HttpClient);
  private memo = new Map<string, Observable<unknown>>();
  private get<T>(url: string): Observable<T> {
    if (!this.memo.has(url)) this.memo.set(url, this.http.get<T>(url).pipe(shareReplay(1)));
    return this.memo.get(url) as Observable<T>;
  }
  meta() { return this.get<Meta>('/api/meta'); }
  results(year: number) { return this.get<Result[]>(`/api/results/${year}`); }
  parties(year: number, state: string | null) { return this.get<PartyRow[]>(`/api/parties/${year}` + (state ? `?state=${state}` : '')); }
  partyShare(year: number, party: string) { return this.get<PartyShare[]>(`/api/party-share/${year}/${encodeURIComponent(party)}`); }
  trend(party: string) { return this.get<TrendRow[]>(`/api/trends?party=${encodeURIComponent(party)}`); }
  constituency(id: number) { return this.get<ConstituencyDetail>(`/api/constituencies/${id}`); }
  affidavits(year: number, state: string | null) { return this.get<AffidavitSummary[]>(`/api/affidavits/${year}` + (state ? `?state=${state}` : '')); }
  search(q: string) { return this.http.get<SearchHit[]>(`/api/search?q=${encodeURIComponent(q)}`); }
  /** Constituency + state boundaries for one delimitation, bundled with the app. */
  boundaries(set: string) { return this.get<Topology>(`geo/pc_${set}.topo.json`); }
}
