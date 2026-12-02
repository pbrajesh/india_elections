import { Component, ElementRef, effect, input, output, viewChild, signal, OnDestroy, afterNextRender, untracked } from '@angular/core';
import { geoMercator, geoPath, GeoPath, GeoPermissibleObjects, GeoProjection } from 'd3-geo';
import { select, Selection } from 'd3-selection';
import { zoom, zoomIdentity, ZoomBehavior } from 'd3-zoom';
import 'd3-transition';
import { feature, mesh } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, FeatureCollection, Geometry } from 'geojson';

/** Properties of each constituency shape in pc_<set>.topo.json */
export interface PcProps { st: string; state: string; pc_no: number; pc_name: string; }
/** A marker for elections without boundaries (1951-1971). */
export interface MapPoint { id: number; lat: number; lon: number; st: string; }
type PFeature = Feature<Geometry, PcProps>;
type SFeature = Feature<Geometry, { st: string; state: string }>;

const W = 1000, H = 1050;
export const geoKey = (p: PcProps) => `${p.st}-${p.pc_no}`;

/**
 * India map with one layer of constituency polygons (1977 onwards) or, when `points` is set,
 * grey constituency shapes as a background with one dot per seat on top (1951-1971).
 */
@Component({ selector: 'app-pc-map', templateUrl: './pc-map.html', styleUrl: './pc-map.scss' })
export class PcMap implements OnDestroy {
  topology = input.required<Topology>();
  /** Polygon fill keyed by geoKey(); ignored in points mode. */
  fill = input.required<(key: string) => string>();
  dim = input<(key: string) => boolean>(() => false);
  tooltip = input.required<(key: string) => string>();
  points = input<MapPoint[] | null>(null);
  pointFill = input<(id: number) => string>(() => '#888');
  pointDim = input<(id: number) => boolean>(() => false);
  pointTooltip = input<(id: number) => string>(() => '');
  selectedKey = input<string | null>(null);
  selectedPoint = input<number | null>(null);
  /** geoKeys (or point ids as strings) the view should zoom to; null = whole country. */
  focus = input<{ keys?: string[]; points?: number[] } | null>(null);
  showBorders = input(true);

  shapeClick = output<string>();
  pointClick = output<number>();

  private svgRef = viewChild.required<ElementRef<SVGSVGElement>>('svg');
  protected tip = signal<{ html: string; x: number; y: number } | null>(null);
  private path!: GeoPath<unknown, GeoPermissibleObjects>;
  private projection!: GeoProjection;
  private pcs: PFeature[] = [];
  private root!: Selection<SVGGElement, unknown, null, undefined>;
  private zoomer!: ZoomBehavior<SVGSVGElement, unknown>;
  private ready = signal(false);
  private k = signal(1);
  private builtFor: Topology | null = null;

  constructor() {
    afterNextRender(() => { this.build(); this.ready.set(true); });
    effect(() => {
      const fill = this.fill(), dim = this.dim(), pts = this.points();
      this.topology();
      if (!this.ensureBuilt()) return;
      this.root.select('g.pcs').classed('background', !!pts).selectAll<SVGPathElement, PFeature>('path')
        .attr('fill', d => (pts ? null : fill(geoKey(d.properties))))
        .classed('dim', d => !pts && dim(geoKey(d.properties)));
    });
    effect(() => {
      const pts = this.points() ?? [], f = this.pointFill(), dim = this.pointDim(), sel = this.selectedPoint(), k = this.k();
      this.topology();
      if (!this.ensureBuilt()) return;
      const r = Math.max(1.2, 5.5 / Math.sqrt(k));
      this.root.select('g.points').selectAll<SVGCircleElement, MapPoint>('circle')
        .data(pts, d => d.id).join('circle')
        .attr('cx', d => this.projection([d.lon, d.lat])![0])
        .attr('cy', d => this.projection([d.lon, d.lat])![1])
        .attr('r', d => (d.id === sel ? r * 1.6 : r))
        .attr('fill', d => f(d.id))
        .classed('dim', d => dim(d.id))
        .classed('sel', d => d.id === sel)
        .on('mousemove', (ev: MouseEvent, d) => this.showTip(ev, this.pointTooltip()(d.id)))
        .on('mouseleave', () => this.tip.set(null))
        .on('click', (_e, d) => this.pointClick.emit(d.id));
      this.root.select('g.points').selectAll<SVGCircleElement, MapPoint>('circle.sel').raise();
    });
    effect(() => {
      const show = this.showBorders();
      this.topology();
      if (this.ensureBuilt()) this.root.select('g.pcs').classed('no-borders', !show);
    });
    effect(() => {
      const key = this.selectedKey();
      this.topology();
      if (!this.ensureBuilt()) return;
      const f = this.pcs.find(d => geoKey(d.properties) === key);
      this.root.select('path.selected').attr('d', f && !this.points() ? this.path(f) : null);
    });
    effect(() => {
      const f = this.focus();
      this.topology(); this.points();
      if (this.ensureBuilt()) untracked(() => this.zoomTo(f));
    });
  }

  /** Rebuild the SVG when the boundary set changed; every effect calls this first so they never draw on a stale map. */
  private ensureBuilt(): boolean {
    if (!this.ready()) return false;
    if (untracked(() => this.topology()) !== this.builtFor) untracked(() => this.build());
    return true;
  }

  private showTip(ev: MouseEvent, html: string) {
    const box = this.svgRef().nativeElement.getBoundingClientRect();
    this.tip.set({ html, x: ev.clientX - box.left, y: ev.clientY - box.top });
  }

  private build() {
    const topo = this.topology();
    this.builtFor = topo;
    const pObj = topo.objects['pcs'] as GeometryCollection<PcProps>;
    const sObj = topo.objects['states'] as GeometryCollection<{ st: string; state: string }>;
    const pfc = feature(topo, pObj) as FeatureCollection<Geometry, PcProps>;
    this.pcs = pfc.features;

    this.projection = geoMercator().fitExtent([[10, 10], [W - 10, H - 10]], pfc);
    this.path = geoPath(this.projection);

    const svg = select(this.svgRef().nativeElement).attr('viewBox', `0 0 ${W} ${H}`);
    svg.selectAll('*').remove();
    this.root = svg.append('g');
    this.root.append('g').attr('class', 'pcs')
      .selectAll('path').data(this.pcs).join('path')
      .attr('d', d => this.path(d))
      .on('mousemove', (ev: MouseEvent, d) => {
        if (this.points()) return;
        this.showTip(ev, this.tooltip()(geoKey(d.properties)));
        this.root.select('path.hover').attr('d', this.path(d));
      })
      .on('mouseleave', () => { this.tip.set(null); this.root.select('path.hover').attr('d', null); })
      .on('click', (_ev, d) => { if (!this.points()) this.shapeClick.emit(geoKey(d.properties)); });
    this.root.append('path').attr('class', 'state-borders').attr('d', this.path(mesh(topo, sObj, (a, b) => a !== b)));
    this.root.append('path').attr('class', 'country-outline').attr('d', this.path(mesh(topo, sObj, (a, b) => a === b)));
    this.root.append('path').attr('class', 'hover');
    this.root.append('path').attr('class', 'selected');
    this.root.append('g').attr('class', 'points');

    this.zoomer = zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 60])
      .translateExtent([[-W * 0.2, -H * 0.2], [W * 1.2, H * 1.2]])
      .on('zoom', ev => { this.root.attr('transform', ev.transform.toString()); this.k.set(ev.transform.k); });
    svg.call(this.zoomer);
  }

  private zoomTo(f: { keys?: string[]; points?: number[] } | null) {
    const svg = select(this.svgRef().nativeElement);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    if (f?.keys?.length) {
      const keys = new Set(f.keys);
      for (const p of this.pcs) if (keys.has(geoKey(p.properties))) {
        const [[a, b], [c, d]] = this.path.bounds(p);
        x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d);
      }
    } else if (f?.points?.length) {
      const ids = new Set(f.points);
      for (const p of this.points() ?? []) if (ids.has(p.id)) {
        const [x, y] = this.projection([p.lon, p.lat])!;
        x0 = Math.min(x0, x - 15); y0 = Math.min(y0, y - 15); x1 = Math.max(x1, x + 15); y1 = Math.max(y1, y + 15);
      }
    }
    if (!isFinite(x0)) { svg.transition().duration(600).call(this.zoomer.transform, zoomIdentity); return; }
    const k = Math.min(60, 0.9 / Math.max((x1 - x0) / W, (y1 - y0) / H));
    const t = zoomIdentity.translate(W / 2, H / 2).scale(k).translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
    svg.transition().duration(750).call(this.zoomer.transform, t);
  }

  zoomBy(factor: number) { select(this.svgRef().nativeElement).transition().duration(300).call(this.zoomer.scaleBy, factor); }
  resetZoom() { this.zoomTo(this.focus()); }
  ngOnDestroy() { select(this.svgRef().nativeElement).on('.zoom', null); }
}
