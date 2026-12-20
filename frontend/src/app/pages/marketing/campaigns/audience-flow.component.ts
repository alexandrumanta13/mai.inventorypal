import { DecimalPipe } from '@angular/common';
import { Component, ElementRef, Input, NgZone, OnDestroy, OnInit, inject } from '@angular/core';

export interface AudienceExit {
  label: string;
  count: number;
  fill: string;
}

/** Draws how the matched people split into recipients and each reason for being left out. */
@Component({
  selector: 'app-audience-flow',
  standalone: true,
  imports: [DecimalPipe],
  template: `
    <svg
      role="img"
      [attr.aria-label]="(recipients | number) + ' din ' + (matched | number) + ' clienți rămân pe lista de trimitere'"
      [attr.viewBox]="'0 0 ' + width + ' ' + drawing.height"
      [style.height.px]="drawing.height"
    >
      <path [attr.d]="drawing.main" fill="var(--fill-safe)"></path>
      @for (branch of drawing.branches; track branch.label) {
        <path [attr.d]="branch.path" [attr.fill]="branch.fill"></path>
      }
    </svg>
    <div class="labels">
      @for (branch of drawing.branches; track branch.label) {
        <div [style.left.px]="branch.x" [style.width.px]="drawing.gap - 8">
          <strong>{{ branch.count | number }}</strong>
          @if (!narrow) {
            {{ branch.label }}
          }
        </div>
      }
    </div>
  `,
  styles: `
    :host { display: block; }
    svg { display: block; width: 100%; }
    path { transition: d 0.4s cubic-bezier(0.2, 0.8, 0.2, 1); }
    .labels { position: relative; height: 46px; }
    .labels div { position: absolute; top: 6px; color: var(--color-muted); font-size: 0.75rem; line-height: 1.3; }
    strong { display: block; color: var(--color-text); font-size: 0.9375rem; font-variant-numeric: tabular-nums; }
  `,
})
export class AudienceFlowComponent implements OnInit, OnDestroy {
  @Input() matched = 0;
  @Input() recipients = 0;
  @Input() exits: AudienceExit[] = [];

  width = 720;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly resize = new ResizeObserver(([entry]) =>
    // Waiting a frame keeps the redraw out of the observer's own loop.
    requestAnimationFrame(() =>
      this.zone.run(() => (this.width = Math.max(240, Math.round(entry.contentRect.width)))),
    ),
  );

  ngOnInit(): void {
    this.resize.observe(this.host);
  }

  ngOnDestroy(): void {
    this.resize.disconnect();
  }

  get narrow(): boolean {
    return this.width < 520;
  }

  get drawing() {
    const radius = 10;
    // The narrow drawing is lower so that a thick branch never covers the next one.
    const scale = (this.narrow ? 50 : 100) / (this.matched || 1);
    const main = this.recipients * scale;
    const exits = this.exits.map((exit) => ({ ...exit, size: Math.max(2, exit.count * scale) }));
    const total = main + exits.reduce((sum, exit) => sum + exit.size, 0);
    const height = total + radius + 26;
    const start = this.width * (this.narrow ? 0.04 : 0.1);
    const lastEdge = radius + (exits.at(-1)?.size ?? 0);
    const gap = Math.min(
      (this.width - start) / (exits.length + (this.narrow ? 0 : 0.75) || 1),
      (this.width - start - lastEdge) / Math.max(1, exits.length - 1),
    );

    let bottom = total;
    const branches = exits.map((exit, index) => {
      const top = bottom - exit.size;
      const x = start + gap * index;
      const outer = radius + exit.size;
      const path =
        `M0 ${top + 0.6}H${x}A${outer} ${outer} 0 0 1 ${x + outer} ${top + outer}V${height}` +
        `H${x + radius}V${bottom + radius}A${radius} ${radius} 0 0 0 ${x} ${bottom}H0Z`;
      bottom = top;
      return { ...exit, path, x: x + (this.narrow ? 0 : radius) };
    });
    return { main: `M0 0H${this.width}V${main}H0Z`, branches, height, gap };
  }
}
