import { MarketingSegment, SegmentCondition } from '../../../services/marketing-campaigns.service';

interface ConditionField {
  key: string;
  group: 'Comenzi' | 'Emailuri' | 'Client';
  label: string;
  kind: 'days' | 'number' | 'text' | 'choice';
  unit?: string;
  start: number | string;
  choices?: Record<string, string>;
}

export const CONDITION_FIELDS: ConditionField[] = [
  { key: 'ordered_within_days', group: 'Comenzi', label: 'au comandat în ultimele', kind: 'days', unit: 'zile', start: 60 },
  { key: 'not_ordered_within_days', group: 'Comenzi', label: 'nu au comandat în ultimele', kind: 'days', unit: 'zile', start: 180 },
  { key: 'order_count', group: 'Comenzi', label: 'număr de comenzi', kind: 'number', start: 2 },
  { key: 'total_spent', group: 'Comenzi', label: 'total cheltuit', kind: 'number', unit: 'lei', start: 300 },
  { key: 'average_order_value', group: 'Comenzi', label: 'valoare medie a comenzii', kind: 'number', unit: 'lei', start: 200 },
  { key: 'opened_within_days', group: 'Emailuri', label: 'au deschis un email în ultimele', kind: 'days', unit: 'zile', start: 90 },
  { key: 'clicked_within_days', group: 'Emailuri', label: 'au dat click în ultimele', kind: 'days', unit: 'zile', start: 90 },
  { key: 'not_opened_within_days', group: 'Emailuri', label: 'nu au deschis niciun email în ultimele', kind: 'days', unit: 'zile', start: 90 },
  { key: 'city', group: 'Client', label: 'orașul este', kind: 'text', start: '' },
  { key: 'state', group: 'Client', label: 'județul este', kind: 'text', start: '' },
  { key: 'email_domain', group: 'Client', label: 'furnizorul de email este', kind: 'text', start: 'gmail.com' },
  { key: 'acquisition_source', group: 'Client', label: 'sursa contactului este', kind: 'text', start: '' },
  { key: 'quality_score', group: 'Client', label: 'scorul adresei', kind: 'number', unit: 'din 100', start: 80 },
  {
    key: 'marketing_permission', group: 'Client', label: 'acordul de marketing este', kind: 'choice', start: 'consented',
    choices: {
      consented: 'dat explicit',
      existing_customer_basis: 'client existent',
      not_consented: 'refuzat',
      unknown: 'necunoscut',
    },
  },
  {
    key: 'send_eligibility', group: 'Client', label: 'starea adresei este', kind: 'choice', start: 'safe_to_send',
    choices: {
      safe_to_send: 'se poate trimite',
      review: 'de verificat',
      pending: 'neverificată',
      do_not_send: 'nu se trimite',
    },
  },
];

export const OPERATORS: Record<string, string> = {
  gte: 'cel puțin',
  lte: 'cel mult',
  eq: 'exact',
  gt: 'peste',
  lt: 'sub',
};

export function conditionField(key: string): ConditionField | undefined {
  return CONDITION_FIELDS.find((field) => field.key === key);
}

/** The rules of a segment, as one sentence that can be read without opening it. */
export function segmentSentence(segment: MarketingSegment): string {
  if (segment.sourceType === 'manual_upload') {
    return segment.sourceLabel ? `Listă încărcată: ${segment.sourceLabel}` : 'Listă încărcată';
  }
  if (segment.sourceType === 'split') return 'Parte dintr-un segment împărțit';
  const parts = (segment.conditions || []).map(conditionText);
  const sentence = parts.join(segment.matchMode === 'any' ? ' sau ' : ' și ');
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

function conditionText({ field: key, operator, value }: SegmentCondition): string {
  const field = conditionField(key);
  if (!field) return key.replace(/_/g, ' ');
  if (field.kind === 'choice') return `${field.label}: ${field.choices?.[String(value)] || value}`;
  if (field.kind === 'text') return `${field.label} ${[value].flat().join(' sau ')}`;
  const op = field.kind === 'number' ? `${OPERATORS[operator || 'gte'] || OPERATORS['gte']} ` : '';
  return `${field.label} ${op}${Number(value).toLocaleString('ro-RO')} ${field.unit || ''}`.trim();
}
