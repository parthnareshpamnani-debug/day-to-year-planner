import { ai } from '@appdeploy/sdk';

type Options = Parameters<typeof ai.generate>[0];

const ADVICE =
  ' For questions about priorities or advice, refer to specific activities and dates from the schedule, ' +
  'give up to three priorities in order with a short reason for each, and suggest one next step. ' +
  'If the schedule has too little information, say so and ask about the most important goal or deadline.';

export async function generateReply(options: Options) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await ai.generate({
        ...options,
        system: (options.system || '') + ADVICE,
        thinkingMode: 'DEEP',
        maxTokens: 6000,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'unknown error';
      console.error('AI attempt ' + attempt + ' failed: ' + message.slice(0, 300));
      if (attempt >= 3 || !message.includes('503')) throw err;
      await new Promise(resolve => setTimeout(resolve, 1500 * attempt));
    }
  }
}
