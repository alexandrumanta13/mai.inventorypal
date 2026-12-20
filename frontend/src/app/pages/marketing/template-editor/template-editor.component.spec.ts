import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { createStarterStudioDocument, DEFAULT_BRAND_KITS } from './studio-compiler.model';
import { TemplateEditorComponent } from './template-editor.component';

describe('TemplateEditorComponent', () => {
  const kit = DEFAULT_BRAND_KITS[0];
  let http: HttpTestingController;
  let fixture: ComponentFixture<TemplateEditorComponent>;
  let page: TemplateEditorComponent;
  const saved = () => ({
    id: 1, name: 'Iarnă', domainId: 1, status: 'draft', subject: 'Salut', preheader: 'Noutăți',
    builderProject: JSON.parse(JSON.stringify(createStarterStudioDocument(kit, 'Iarnă'))),
    mjmlSource: '<mjml></mjml>', compiledHtml: '<p></p>', currentVersion: 0, revision: 3, updatedAt: '',
  });
  const patch = () => http.expectOne((r) => r.method === 'PATCH');

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: '1' })) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(TemplateEditorComponent);
    page = fixture.componentInstance;
    fixture.detectChanges();
    http.expectOne('/api/marketing/templates/1').flush(saved());
    fixture.detectChanges();
  });

  afterEach(() => fixture.destroy());

  it('saves the last change before the page is left', async () => {
    page.onEnvelopeChange('subject', 'Subiect nou');
    const leaving = page.canLeave();
    const request = patch();
    expect(request.request.body.subject).toBe('Subiect nou');
    request.flush({ ...saved(), revision: 4 });
    expect(await leaving).toBeTrue();
  });

  it('asks before leaving when the save failed', async () => {
    const ask = spyOn(window, 'confirm').and.returnValue(false);
    page.onEnvelopeChange('subject', 'Subiect nou');
    const leaving = page.canLeave();
    patch().flush({}, { status: 500, statusText: 'x' });
    expect(await leaving).toBeFalse();
    expect(ask).toHaveBeenCalled();
    page.dirty = false;
  });

  it('keeps what is typed while a save is on its way, then saves it too', async () => {
    page.onEnvelopeChange('subject', 'A');
    const done = page.flush();
    const first = patch();
    page.onEnvelopeChange('subject', 'AB');
    first.flush({ ...saved(), subject: 'A', revision: 4 });
    await new Promise((resolve) => setTimeout(resolve));
    expect(page.template?.subject).toBe('AB');
    const second = patch();
    expect(second.request.body).toEqual(jasmine.objectContaining({ subject: 'AB', revision: 4 }));
    second.flush({ ...saved(), revision: 5 });
    expect(await done).toBeTrue();
  });

  it('drops the old blocks when the code is edited by hand, and undo brings them back', async () => {
    page.askCodeOnly();
    page.confirmYes();
    page.rawMjmlDraft = '<mjml>scris de mână</mjml>';
    page.markDirty();
    const done = page.flush();
    const request = patch();
    expect(request.request.body.builderProject).toBeNull();
    expect(request.request.body.mjmlSource).toContain('scris de mână');
    request.flush({ ...saved(), builderProject: null, revision: 4 });
    await done;
    page.undo();
    expect(page.studioDoc?.blocks.length).toBeGreaterThan(2);
    page.dirty = false;
  });

  it('keeps the header first and the footer last', () => {
    const blocks = page.studioDoc!.blocks;
    const last = blocks.length - 1;
    page.onBlockAction(last, 'remove');
    page.onBlockAction(0, 'remove');
    page.onBlockAction(1, 'up');
    page.onBlockAction(last - 1, 'down');
    expect(blocks.map((b) => b.type)).toEqual(['header', 'hero', 'products', 'benefits', 'footer']);
    page.dirty = false;
  });
});
