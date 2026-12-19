import { Injectable, Logger } from '@nestjs/common';
import OpenAI from 'openai';
import {
  extractCustomerWrittenText,
  hasHardcoreProfanity,
  isExplicitStandaloneUnsubscribe,
  isOrderOrSupportNotUnsubscribe,
  isProductComplaintNotAbuse,
  isTrivialCleanReply,
} from './email-signal-classification';

/**
 * LLM-based Email Categorization Service
 *
 * Uses OpenAI GPT-4o-mini for intelligent email categorization
 * Focuses on unsubscribe requests and abuse/offensive content detection
 *
 * Cost: ~$0.15/1M input tokens (~400 tokens/email = $0.00006/email)
 */
@Injectable()
export class LLMCategorizationService {
  private readonly logger = new Logger(LLMCategorizationService.name);
  private openai: OpenAI;

  constructor() {
    const apiKey = process.env.OPENAI_API_KEY;

    if (!apiKey) {
      this.logger.warn('OpenAI API key not configured. LLM categorization will be disabled.');
      this.openai = null;
    } else {
      this.openai = new OpenAI({ apiKey });
      this.logger.log('OpenAI LLM categorization service initialized');
    }
  }

  /**
   * Check if LLM is configured and available
   */
  isAvailable(): boolean {
    return !!this.openai;
  }

  /**
   * Categorize email using OpenAI GPT-4o-mini
   * Returns category: 'unsubscribe' | 'abuse' | 'clean' | 'ignore' | 'uncertain'
   *
   * IMPORTANT: Only call this for non-order, non-bounce emails
   * Order emails should be filtered out BEFORE calling this method
   */
  async categorizeEmail(emailData: {
    from: string;
    subject: string;
    body: string;
  }): Promise<{
    category: 'unsubscribe' | 'abuse' | 'clean' | 'ignore' | 'uncertain';
    confidence: number; // 0-100
    reasoning?: string;
  }> {
    if (!this.isAvailable()) {
      this.logger.warn('LLM not available, returning uncertain');
      return { category: 'uncertain', confidence: 0 };
    }

    try {
      const cleanBody = extractCustomerWrittenText(emailData.body || '');
      const signalText = `${emailData.subject || ''}\n${cleanBody}`;

      if (hasHardcoreProfanity(signalText)) {
        return {
          category: 'abuse',
          confidence: 95,
          reasoning: 'Explicit hardcore profanity detected in customer message',
        };
      }

      if (isExplicitStandaloneUnsubscribe(emailData.subject || '', cleanBody)) {
        return {
          category: 'unsubscribe',
          confidence: 95,
          reasoning: 'Explicit standalone unsubscribe request',
        };
      }

      if (isTrivialCleanReply(cleanBody, emailData.subject || '')) {
        return {
          category: 'clean',
          confidence: 95,
          reasoning: 'Short polite acknowledgement or empty reply after stripping quoted thread',
        };
      }

      // Truncate stripped customer body to ~1000 chars to reduce token usage
      const truncatedBody = cleanBody.substring(0, 1000);

      const prompt = `Analyze ONLY what the customer wrote below (quoted thread history has already been removed) and categorize it into the exact 3-tier e-commerce policy.

EMAIL DATA:
From: ${emailData.from}
Subject: ${emailData.subject}
Customer message (first 1000 chars): ${truncatedBody}

CATEGORIES (choose ONE):
1. "abuse" (GLOBAL BLOCK):
   - Explicit profanity/vulgarity (RO/EN swear words), direct personal insults aimed at staff/company ("nesimțiților", "idioților", "cretinilor", "gunoaie"), explicit threats, OR fraud accusations ("țepari", "escroci", "hoților", "doar înșelați oamenii").
   - DO NOT mark normal product/delivery complaints as "abuse"! Examples that MUST be "clean" (NOT "abuse"): "Am primit, e de proastă calitate", "Material prost", "Este o cârpă", "A întârziat coletul", "S-a cusut prost".

2. "unsubscribe" (PER-STORE MARKETING OPT-OUT):
   - Explicit request to stop receiving marketing emails/newsletters/promotions ("vreau să mă dezabonez", "dezabonare", "nu mai trimiteți mailuri/oferte", "scoateți-mă din listă", "unsubscribe")
   - OR explicit permanent hostile rejection of ever buying from this brand again ("Nu mai cumpăr în veci de la voi", "Nu mai comand niciodată de la voi", "Nu mai vreau să aud de voi").
   - NEVER mark order cancellations or product refusals as "unsubscribe"! Examples that MUST be "clean" (NOT "unsubscribe"):
     ❌ "Nu mai vreau" (on an order thread) → "clean"
     ❌ "Îmi pare rău, nu mai doresc lenjeria" → "clean"
     ❌ "Vreau să anulez comanda" / "Renunț la comandă" → "clean"

3. "clean" (KEEP ELIGIBLE):
   - Normal customer service, order cancellations, returns, refunds, delivery inquiries, polite replies ("Mulțumesc"), or product quality complaints without profanity/fraud accusations.

4. "ignore":
   - Automated vendor/system/newsletter email not written by a customer.

Romanian (with or without diacritics) and English are both common.

RESPOND ONLY WITH VALID JSON:
{
  "category": "unsubscribe" | "abuse" | "clean" | "ignore",
  "confidence": 0-100,
  "reasoning": "brief explanation in 1 sentence"
}`;

      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini', // Cheapest, fastest model
        messages: [
          {
            role: 'system',
            content: 'You are an expert email categorization system. Respond ONLY with valid JSON.',
          },
          {
            role: 'user',
            content: prompt,
          },
        ],
        temperature: 0.1, // Low temperature for consistent, deterministic results
        max_tokens: 150, // Small response = lower cost
        response_format: { type: 'json_object' }, // Force JSON response
      });

      const content = response.choices[0]?.message?.content;
      if (!content) {
        throw new Error('Empty response from OpenAI');
      }

      const result = JSON.parse(content);
      let finalCategory: 'unsubscribe' | 'abuse' | 'clean' | 'ignore' | 'uncertain' =
        result.category || 'uncertain';
      let finalConfidence = Number(result.confidence || 0);
      let finalReasoning = result.reasoning;

      if (finalCategory === 'unsubscribe' && isOrderOrSupportNotUnsubscribe(emailData.subject || '', cleanBody)) {
        finalCategory = 'clean';
        finalConfidence = 90;
        finalReasoning = 'Overridden: order/support message without marketing opt-out intent';
      } else if (finalCategory === 'abuse' && isProductComplaintNotAbuse(signalText)) {
        finalCategory = 'clean';
        finalConfidence = 90;
        finalReasoning = 'Overridden: product quality complaint without profanity or fraud accusation';
      }

      this.logger.log(
        `LLM categorized email: ${finalCategory} (confidence: ${finalConfidence}%) - ${(emailData.subject || '').substring(0, 50)}`,
      );

      return {
        category: finalCategory,
        confidence: finalConfidence,
        reasoning: finalReasoning,
      };
    } catch (error) {
      this.logger.error(`LLM categorization failed: ${error.message}`);
      return { category: 'uncertain', confidence: 0 };
    }
  }

  /**
   * Batch categorize multiple emails
   * Processes emails sequentially to respect rate limits
   * Returns array of categorization results
   */
  async categorizeEmailBatch(
    emails: Array<{ from: string; subject: string; body: string }>,
  ): Promise<
    Array<{
      category: 'unsubscribe' | 'abuse' | 'clean' | 'ignore' | 'uncertain';
      confidence: number;
      reasoning?: string;
    }>
  > {
    const results = [];

    for (const email of emails) {
      const result = await this.categorizeEmail(email);
      results.push(result);

      // Small delay to respect rate limits (10 req/sec for gpt-4o-mini tier 1)
      await new Promise((resolve) => setTimeout(resolve, 120)); // 120ms = ~8 req/sec
    }

    return results;
  }

  /**
   * Get estimated cost for categorizing N emails
   */
  getEstimatedCost(emailCount: number): {
    inputTokens: number;
    outputTokens: number;
    totalCost: number;
  } {
    // Estimates:
    // - Input: ~400 tokens/email (prompt + email data)
    // - Output: ~50 tokens/email (JSON response)
    // - gpt-4o-mini pricing: $0.15/1M input, $0.60/1M output

    const inputTokens = emailCount * 400;
    const outputTokens = emailCount * 50;

    const inputCost = (inputTokens / 1_000_000) * 0.15;
    const outputCost = (outputTokens / 1_000_000) * 0.6;
    const totalCost = inputCost + outputCost;

    return {
      inputTokens,
      outputTokens,
      totalCost: Math.round(totalCost * 100) / 100, // Round to 2 decimals
    };
  }
}
