import { Injectable } from '@nestjs/common';

export type TemplateContentField = 'subject' | 'preheader' | 'content';
export type TemplateContentIssueSeverity = 'error' | 'warning';

export interface MergeTagDefinition {
  key: string;
  token: string;
  label: string;
  description: string;
  category: 'customer' | 'commerce' | 'system';
  sample: string;
  required?: boolean;
}

export interface TemplateContentIssue {
  code: string;
  severity: TemplateContentIssueSeverity;
  field: TemplateContentField;
  message: string;
  token?: string;
}

export interface TemplateContentValidation {
  valid: boolean;
  errors: number;
  warnings: number;
  usedTags: string[];
  issues: TemplateContentIssue[];
}

const MERGE_TAG_PATTERN = /{{\s*([a-zA-Z0-9_]+)\s*}}/g;
const UNSUBSCRIBE_LINK_PATTERN = /<[^>]+\bhref\s*=\s*["'][^"']*{{\s*unsubscribe_url\s*}}[^"']*["'][^>]*>/i;

const MERGE_TAGS: MergeTagDefinition[] = [
  {
    key: 'first_name',
    token: '{{first_name}}',
    label: 'First name',
    description: 'Customer first name',
    category: 'customer',
    sample: 'Alex',
  },
  {
    key: 'last_name',
    token: '{{last_name}}',
    label: 'Last name',
    description: 'Customer last name',
    category: 'customer',
    sample: 'Popescu',
  },
  {
    key: 'full_name',
    token: '{{full_name}}',
    label: 'Full name',
    description: 'Customer full name',
    category: 'customer',
    sample: 'Alex Popescu',
  },
  {
    key: 'email',
    token: '{{email}}',
    label: 'Email',
    description: 'Validated recipient address',
    category: 'customer',
    sample: 'alex.popescu@example.com',
  },
  {
    key: 'company',
    token: '{{company}}',
    label: 'Company',
    description: 'Customer company, when available',
    category: 'customer',
    sample: 'Exemplu SRL',
  },
  {
    key: 'city',
    token: '{{city}}',
    label: 'City',
    description: 'Customer billing city',
    category: 'customer',
    sample: 'Bucuresti',
  },
  {
    key: 'total_orders',
    token: '{{total_orders}}',
    label: 'Total orders',
    description: 'Number of known customer orders',
    category: 'commerce',
    sample: '4',
  },
  {
    key: 'total_spent',
    token: '{{total_spent}}',
    label: 'Total spent',
    description: 'Known customer spend in RON',
    category: 'commerce',
    sample: '1.249,90 lei',
  },
  {
    key: 'last_order_date',
    token: '{{last_order_date}}',
    label: 'Last order date',
    description: 'Most recent known order date',
    category: 'commerce',
    sample: '10 iulie 2026',
  },
  {
    key: 'unsubscribe_url',
    token: '{{unsubscribe_url}}',
    label: 'Unsubscribe URL',
    description: 'Unique suppression link generated for every recipient',
    category: 'system',
    sample: 'https://inventorypal.ro/unsubscribe/preview-token',
    required: true,
  },
];

@Injectable()
export class MarketingTemplateContentService {
  catalog(): MergeTagDefinition[] {
    return MERGE_TAGS.map((tag) => ({ ...tag }));
  }

  validate(input: {
    subject: string;
    preheader: string;
    mjmlSource: string;
  }): TemplateContentValidation {
    const subject = input.subject?.trim() || '';
    const preheader = input.preheader?.trim() || '';
    const mjmlSource = input.mjmlSource?.trim() || '';
    const issues: TemplateContentIssue[] = [];

    if (!subject) {
      issues.push({
        code: 'subject_required',
        severity: 'error',
        field: 'subject',
        message: 'Subject is required before publishing.',
      });
    } else if (subject.length > 70) {
      issues.push({
        code: 'subject_long',
        severity: 'warning',
        field: 'subject',
        message: 'Subject is longer than 70 characters and may be truncated in the inbox.',
      });
    }

    if (!preheader) {
      issues.push({
        code: 'preheader_missing',
        severity: 'warning',
        field: 'preheader',
        message: 'Preheader is empty.',
      });
    } else if (preheader.length > 100) {
      issues.push({
        code: 'preheader_long',
        severity: 'warning',
        field: 'preheader',
        message: 'Preheader is longer than 100 characters and may be truncated.',
      });
    }

    if (!mjmlSource) {
      issues.push({
        code: 'content_required',
        severity: 'error',
        field: 'content',
        message: 'Email content is required before publishing.',
      });
    }

    const tagsByField: Record<TemplateContentField, string[]> = {
      subject: this.extractTags(subject),
      preheader: this.extractTags(preheader),
      content: this.extractTags(mjmlSource),
    };
    const usedTags = Array.from(
      new Set(Object.values(tagsByField).flat()),
    ).sort();
    const allowedTags = new Set(MERGE_TAGS.map((tag) => tag.key));

    for (const [field, tags] of Object.entries(tagsByField)) {
      for (const key of tags) {
        if (!allowedTags.has(key)) {
          issues.push({
            code: 'unknown_merge_tag',
            severity: 'error',
            field: field as TemplateContentField,
            token: `{{${key}}}`,
            message: `Unknown merge tag in ${field}: {{${key}}}.`,
          });
        }
      }
    }

    if (!UNSUBSCRIBE_LINK_PATTERN.test(mjmlSource)) {
      issues.push({
        code: 'unsubscribe_link_required',
        severity: 'error',
        field: 'content',
        token: '{{unsubscribe_url}}',
        message: 'Content must include a link whose destination is {{unsubscribe_url}}.',
      });
    }

    const errors = issues.filter((issue) => issue.severity === 'error').length;
    const warnings = issues.filter((issue) => issue.severity === 'warning').length;

    return {
      valid: errors === 0,
      errors,
      warnings,
      usedTags,
      issues,
    };
  }

  render(text: string, overrides: Record<string, unknown> = {}): string {
    const values = new Map(
      MERGE_TAGS.map((tag) => [tag.key, String(overrides[tag.key] ?? tag.sample)]),
    );

    return (text || '').replace(MERGE_TAG_PATTERN, (token, key: string) => {
      return values.get(key) ?? token;
    });
  }

  schemaFor(input: { subject: string; preheader: string; mjmlSource: string }) {
    const usedTags = this.extractTags(
      [input.subject, input.preheader, input.mjmlSource].join('\n'),
    );

    return Object.fromEntries(
      MERGE_TAGS
        .filter((tag) => usedTags.includes(tag.key))
        .map((tag) => [
          tag.key,
          {
            type: tag.key === 'unsubscribe_url' ? 'url' : 'string',
            required: Boolean(tag.required),
            sample: tag.sample,
          },
        ]),
    );
  }

  private extractTags(text: string): string[] {
    const tags = new Set<string>();
    for (const match of text.matchAll(MERGE_TAG_PATTERN)) {
      tags.add(match[1]);
    }
    return Array.from(tags).sort();
  }
}
