import { NextRequest } from 'next/server';
import { verifyRequestAuth } from '@/lib/server/auth';
import { inferBirthHours, type BirthHourInferenceInput } from '@/lib/ziwei/birth-hour-finder';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: auth.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const body = (await req.json()) as Partial<BirthHourInferenceInput>;
    if (
      typeof body.year !== 'number' ||
      typeof body.month !== 'number' ||
      typeof body.day !== 'number' ||
      (body.gender !== 'male' && body.gender !== 'female')
    ) {
      return new Response(JSON.stringify({ error: '请提供有效的公历年月日与性别' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const result = inferBirthHours({
      year: body.year,
      month: body.month,
      day: body.day,
      gender: body.gender,
      hairWhorl: body.hairWhorl,
      appearanceTraits: body.appearanceTraits,
      personalityTraits: body.personalityTraits,
      familyTraits: body.familyTraits,
      careerTraits: body.careerTraits,
      loveStartYear: body.loveStartYear,
      loveStartMonth: body.loveStartMonth,
      conflictYear: body.conflictYear,
    });

    // API 返回摘要字段，省略完整 12 张 chart 大对象以节省带宽
    return new Response(
      JSON.stringify({
        top3: result.top3.map(({ chart: _chart, ...rest }) => rest),
        distinguishingQuestions: result.distinguishingQuestions,
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : '定盘推算失败';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
