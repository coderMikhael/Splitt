import { NextResponse } from 'next/server';
import { getActiveActor } from '@/lib/session';
import { runIntakeExtraction } from '@/modules/intake/service';

export async function POST(request: Request) {
  try {
    const actor = await getActiveActor();
    const contentType = request.headers.get('content-type') ?? '';

    let text: string | undefined;
    let inputOrigin: 'AI' | 'CSV' | undefined;
    let file:
      | {
          bytes: Uint8Array;
          mimeType: string;
          filename: string;
        }
      | undefined;

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const rawText = formData.get('text');
      if (typeof rawText === 'string' && rawText.trim()) {
        text = rawText;
      }
      const rawOrigin = formData.get('inputOrigin');
      if (rawOrigin === 'AI' || rawOrigin === 'CSV') {
        inputOrigin = rawOrigin;
      }
      const uploaded = formData.get('file');
      if (uploaded instanceof File && uploaded.size > 0) {
        const buf = new Uint8Array(await uploaded.arrayBuffer());
        file = {
          bytes: buf,
          mimeType: uploaded.type || 'application/octet-stream',
          filename: uploaded.name || 'upload',
        };
      }
    } else {
      const body = (await request.json().catch(() => ({}))) as {
        text?: string;
        inputOrigin?: 'AI' | 'CSV';
      };
      if (typeof body.text === 'string' && body.text.trim()) {
        text = body.text;
      }
      if (body.inputOrigin === 'AI' || body.inputOrigin === 'CSV') {
        inputOrigin = body.inputOrigin;
      }
    }

    const result = await runIntakeExtraction(actor.id, {
      inputOrigin,
      text,
      file,
    });

    return NextResponse.json(result, { status: result.ok ? 200 : 422 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Intake request failed.';
    return NextResponse.json({ ok: false, error: message, drafts: [], holdChecks: [8] }, { status: 400 });
  }
}
