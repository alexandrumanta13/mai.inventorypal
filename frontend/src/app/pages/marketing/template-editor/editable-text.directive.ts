import { Directive, ElementRef, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { UNFINISHED } from './email-checks';

/**
 * Plain text written directly on the email. While not focused, it can show a friendlier version
 * (sample values) and marks what is still to be filled in; on focus it shows the stored text.
 */
@Directive({
  selector: '[appEditable]',
  standalone: true,
  host: {
    '[attr.contenteditable]': 'editable ? "plaintext-only" : null',
    '[attr.role]': 'editable ? "textbox" : null',
    '[attr.aria-label]': 'editable ? label : null',
    '[attr.aria-multiline]': 'editable && multiline ? "true" : null',
    '[attr.data-empty]': 'editable ? label : null',
    '[style.white-space]': '"pre-wrap"',
    '(focus)': 'onFocus()',
    '(blur)': 'onBlur()',
    '(input)': 'onInput()',
    '(keydown.enter)': 'onEnter($event)',
  },
})
export class EditableTextDirective implements OnChanges {
  @Input('appEditable') value = '';
  @Input() display: (value: string) => string = (value) => value;
  @Input() editable = false;
  @Input() multiline = false;
  @Input() label = 'Text';
  @Output() valueChange = new EventEmitter<string>();

  private focused = false;

  constructor(private readonly host: ElementRef<HTMLElement>) {}

  ngOnChanges(): void {
    if (!this.focused) this.paint();
    else if (this.read() !== (this.value || '')) this.host.nativeElement.textContent = this.value || '';
  }

  onFocus(): void {
    this.focused = true;
    const el = this.host.nativeElement;
    if (el.textContent !== (this.value || '')) el.textContent = this.value || '';
  }

  onBlur(): void {
    this.focused = false;
    this.paint();
  }

  onInput(): void {
    this.value = this.read();
    this.valueChange.emit(this.value);
  }

  onEnter(event: Event): void {
    if (this.multiline) return;
    event.preventDefault();
    this.host.nativeElement.blur();
  }

  private read(): string {
    const text = (this.host.nativeElement.innerText || '').replace(/\u00a0/g, ' ').replace(/\n$/, '');
    return this.multiline ? text : text.replace(/\s*\n\s*/g, ' ');
  }

  private paint(): void {
    const el = this.host.nativeElement;
    const text = this.display(this.value || '');
    el.textContent = '';
    let from = 0;
    for (const match of text.matchAll(UNFINISHED)) {
      el.append(text.slice(from, match.index));
      const mark = document.createElement('mark');
      mark.textContent = match[0];
      el.append(mark);
      from = match.index + match[0].length;
    }
    if (from < text.length) el.append(text.slice(from));
  }
}
