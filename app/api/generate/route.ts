import { NextRequest, NextResponse } from 'next/server';
import { assertValidSolarDate, generateChart } from '@/lib/ziwei/algorithm';
import type { BirthInfo } from '@/lib/ziwei/types';

export const runtime = 'edge';

export async function POST(req: NextRequest) {
  try {
    const body: unknown = await req.json();
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: '请提供完整的出生信息' }, { status: 400 });
    }

    // 接口边界按运行时数据校验，不能依赖 TypeScript 类型声明。
    const { year, month, day, hour, gender, isLateZi } = body as BirthInfo;
    if (year === undefined || month === undefined || day === undefined || hour === undefined || gender === undefined) {
      return NextResponse.json({ error: '请提供完整的出生信息' }, { status: 400 });
    }
    try {
      assertValidSolarDate(year, month, day);
    } catch {
      return NextResponse.json({ error: '公历日期无效，请检查日期及当月实际天数' }, { status: 400 });
    }
    if (year < 1900 || year > 2050) {
      return NextResponse.json({ error: '出生年份需在1900-2050之间' }, { status: 400 });
    }
    if (!Number.isInteger(hour) || hour < 0 || hour > 11) {
      return NextResponse.json({ error: '时辰无效' }, { status: 400 });
    }
    if (isLateZi !== undefined && typeof isLateZi !== 'boolean') {
      return NextResponse.json({ error: '晚子时标记无效' }, { status: 400 });
    }
    if (gender !== 'male' && gender !== 'female') {
      return NextResponse.json({ error: '性别无效' }, { status: 400 });
    }

    const chart = generateChart(body as BirthInfo);
    return NextResponse.json(chart);
  } catch (err) {
    if (err instanceof SyntaxError) {
      return NextResponse.json({ error: '请求 JSON 无效' }, { status: 400 });
    }
    console.error('Chart generation error:', err);
    // 已知不可排盘规则属于用户输入问题，不作为服务端错误。
    const message = err instanceof Error ? err.message : '命盘生成失败';
    const status = err instanceof Error && err.message.includes('闰十二月') ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
