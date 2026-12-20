import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { MarketingSegment } from '../../../services/marketing-campaigns.service';
import { SegmentBuilderComponent } from './segment-builder.component';
import { segmentSentence } from './segment-conditions';

describe('SegmentBuilderComponent', () => {
  function create() {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(SegmentBuilderComponent);
    fixture.detectChanges();
    return { builder: fixture.componentInstance, http: TestBed.inject(HttpTestingController) };
  }

  it('counts the rules once after the last change and saves the same rules', fakeAsync(() => {
    const { builder, http } = create();
    builder.open(2);
    builder.addCondition();
    builder.conditions[1] = { field: 'email_domain', value: 'gmail.com, yahoo.com' };
    builder.recount();
    tick(400);
    const rules = [
      { field: 'ordered_within_days', value: 60 },
      { field: 'email_domain', operator: 'in', value: ['gmail.com', 'yahoo.com'] },
    ];
    const count = http.expectOne('/api/marketing/segments/preview');
    expect(count.request.body).toEqual({ domainId: 2, matchMode: 'all', conditions: rules });
    count.flush({ total: 900, safeToSend: 800, isRiskyName: false });
    expect(builder.count?.total).toBe(900);

    builder.name = 'Recenți';
    builder.save();
    expect(http.expectOne('/api/marketing/segments').request.body.conditions).toEqual(rules);
    builder.close();
  }));

  it('does not count or save an unfinished rule, and only renames a fixed list', () => {
    const { builder, http } = create();
    builder.open(1);
    builder.name = 'Oraș';
    builder.changeField(builder.conditions[0], 'city');
    expect(builder.canSave).toBeFalse();
    expect(builder.counting).toBeFalse();
    builder.close();

    builder.open(1, { id: 5, name: 'Listă', sourceType: 'manual_upload', isLocked: true } as MarketingSegment);
    builder.name = 'Listă nouă';
    builder.save();
    expect(http.expectOne('/api/marketing/segments/5').request.body).toEqual({ name: 'Listă nouă' });
    builder.close();
  });

  it('describes a segment in words', () => {
    const segment = {
      sourceType: 'rules',
      matchMode: 'any',
      conditions: [
        { field: 'total_spent', operator: 'gte', value: 1500 },
        { field: 'city', value: 'Brașov' },
      ],
    } as MarketingSegment;
    expect(segmentSentence(segment)).toBe('Total cheltuit cel puțin 1.500 lei sau orașul este Brașov');
  });
});
