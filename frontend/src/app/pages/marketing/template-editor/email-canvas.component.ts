import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { StoreBrandKit } from '../../../services/marketing-templates.service';
import { EditableTextDirective } from './editable-text.directive';
import {
  EmailColors,
  emailColors,
  formatPriceRon,
  isReduced,
  SALE_COLOR,
  StudioBlock,
  StudioDocument,
  WARM,
  withSampleValues,
} from './studio-compiler.model';

export type BlockAction = 'up' | 'down' | 'duplicate' | 'remove' | 'add';

/**
 * Draws a Studio email with the same colours and sizes as the sent one. Used by the editor
 * (editable) and by the template library (read only).
 */
@Component({
  selector: 'app-email-canvas',
  standalone: true,
  imports: [CommonModule, EditableTextDirective],
  templateUrl: './email-canvas.component.html',
  styleUrl: './email-canvas.component.scss',
})
export class EmailCanvasComponent {
  @Input({ required: true }) doc!: StudioDocument;
  @Input({ required: true }) kit!: StoreBrandKit;
  @Input() mobile = false;
  @Input() editable = false;
  @Input() selectedId: string | null = null;
  @Input() blockLabel: (block: StudioBlock) => string = () => '';
  @Input() stockOf: (sku: string) => number | null = () => null;

  @Output() selectBlock = new EventEmitter<string>();
  @Output() edited = new EventEmitter<void>();
  @Output() action = new EventEmitter<{ index: number; action: BlockAction }>();
  @Output() pickProducts = new EventEmitter<string>();
  @Output() pickImage = new EventEmitter<string>();

  readonly saleColor = SALE_COLOR;
  readonly warm = WARM;
  readonly price = formatPriceRon;
  readonly reduced = isReduced;
  readonly sample = (value: string): string => withSampleValues(value, this.kit);

  get colors(): EmailColors {
    return emailColors(this.doc, this.kit);
  }

  set(target: object, field: string, value: string): void {
    (target as Record<string, unknown>)[field] = value;
    this.edited.emit();
  }

  isFixed(block: StudioBlock): boolean {
    return block.type === 'header' || block.type === 'footer';
  }

  run(index: number, action: BlockAction, event: Event): void {
    event.stopPropagation();
    this.action.emit({ index, action });
  }
}
