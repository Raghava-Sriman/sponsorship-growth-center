import fs from 'node:fs';
import { NextResponse } from 'next/server';
import { ORIGINAL_DATASET, reseed } from '@/lib/server/reseed';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

// GET: download the original dataset.
export async function GET() {
  const buf = fs.readFileSync(ORIGINAL_DATASET);
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': 'attachment; filename="Sponsor_Dataset.xlsx"',
    },
  });
}

// POST multipart (file=<xlsx>, confirm=REPLACE): re-seed every table from the upload with the same cleaning rules.
// POST multipart (restore=1, confirm=REPLACE): re-seed from the original file.
export async function POST(req: Request) {
  try {
    const form = await req.formData();
    if (form.get('confirm') !== 'REPLACE') return NextResponse.json({ error: 'Confirmation missing' }, { status: 400 });
    if (form.get('restore')) return NextResponse.json(await reseed(null, 'original'));
    const file = form.get('file');
    if (!(file instanceof File)) return NextResponse.json({ error: 'No file' }, { status: 400 });
    if (!/\.xlsx$/i.test(file.name)) return NextResponse.json({ error: 'Upload an .xlsx workbook' }, { status: 400 });
    if (file.size > 5 * 1024 * 1024) return NextResponse.json({ error: 'File too large (max 5 MB)' }, { status: 400 });
    const result = await reseed(Buffer.from(await file.arrayBuffer()), file.name);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
