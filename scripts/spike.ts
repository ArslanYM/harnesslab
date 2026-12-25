// Task 1 spike (throwaway): does DeepSeek tool calling work, and what do responses look like?
// Run: npx tsx --env-file=.env scripts/spike.ts   (throwaway; the CLI itself reads .env without --env-file)
import OpenAI from 'openai';

const client = new OpenAI({ apiKey: process.env.HARNESSLAB_API_KEY, baseURL: 'https://api.deepseek.com' });

const tools: OpenAI.Chat.ChatCompletionTool[] = [{
  type: 'function',
  function: {
    name: 'get_weather',
    description: 'Get current weather for a city',
    parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] },
  },
}];

const models = await client.models.list();
console.log('MODELS:', models.data.map(m => m.id));

for (const model of (process.env.SPIKE_MODELS ?? 'deepseek-chat,deepseek-reasoner').split(',')) {
  console.log(`\n===== ${model} =====`);
  const messages: any[] = [{ role: 'user', content: 'What is the weather in Srinagar? Use the tool.' }];
  try {
    const r1 = await client.chat.completions.create({ model, messages, tools });
    const m1: any = r1.choices[0]!.message;
    console.log('TURN 1 message:', JSON.stringify(m1, null, 2));
    console.log('TURN 1 usage:', JSON.stringify(r1.usage));
    if (!m1.tool_calls?.length) continue;
    messages.push(m1); // send the assistant message back as-is (incl. reasoning_content if present)
    messages.push({ role: 'tool', tool_call_id: m1.tool_calls[0].id, content: '{"temp_c": 4, "sky": "snow"}' });
    const r2 = await client.chat.completions.create({ model, messages, tools });
    console.log('TURN 2 content:', r2.choices[0]!.message.content);
    console.log('TURN 2 usage:', JSON.stringify(r2.usage));
  } catch (e: any) {
    console.log('ERROR', e.status, e.message);
  }
}
