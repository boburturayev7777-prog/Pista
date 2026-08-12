// api/chat.js
// Vercel serverless funksiyasi — Gemini API'ga xavfsiz murojaat qiladi.
// API kalit bu yerda process.env orqali o'qiladi, frontendda hech qachon ko'rinmaydi.

export default async function handler(req, res) {
  // Faqat POST so'rovlarga ruxsat
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Faqat POST so\'rov qabul qilinadi' });
  }

  const { message, history, attachment } = req.body || {};

  const hasText = typeof message === 'string' && message.trim();
  const hasAttachment = attachment && attachment.base64 && attachment.mimeType;

  if (!hasText && !hasAttachment) {
    return res.status(400).json({ error: 'Xabar yoki biriktirma bo\'sh bo\'lishi mumkin emas' });
  }

  // Ruxsat etilgan fayl turlari (xavfsizlik uchun cheklaymiz)
  const allowedMime = [
    'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
    'audio/webm', 'audio/mp3', 'audio/wav', 'audio/ogg'
  ];
  if (hasAttachment && !allowedMime.includes(attachment.mimeType)) {
    return res.status(400).json({ error: 'Bu fayl turi qo\'llab-quvvatlanmaydi' });
  }
  // Hajmni cheklaymiz (~7MB base64 taxminan 5MB asl faylga to'g'ri keladi)
  if (hasAttachment && attachment.base64.length > 7_000_000) {
    return res.status(400).json({ error: 'Fayl hajmi juda katta (5MB gacha bo\'lishi kerak)' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Server sozlanmagan: GEMINI_API_KEY topilmadi' });
  }

  try {
    // Oldingi xabarlarni Gemini formatiga o'giramiz (agar yuborilgan bo'lsa)
    const contents = [];
    if (Array.isArray(history)) {
      for (const item of history) {
        contents.push({
          role: item.role === 'user' ? 'user' : 'model',
          parts: [{ text: item.text }]
        });
      }
    }

    // Joriy xabar: matn + (bo'lsa) rasm yoki audio bir vaqtda yuboriladi
    const currentParts = [];
    if (hasText) currentParts.push({ text: message });
    if (hasAttachment) {
      currentParts.push({
        inlineData: {
          mimeType: attachment.mimeType,
          data: attachment.base64
        }
      });
      if (!hasText) {
        // Faqat biriktirma yuborilgan bo'lsa, modelga qisqa ko'rsatma beramiz
        currentParts.unshift({
          text: attachment.mimeType.startsWith('audio')
            ? 'Bu ovozli xabarni tinglab, unga javob bering.'
            : 'Bu rasmni tahlil qilib, unga javob bering.'
        });
      }
    }
    contents.push({ role: 'user', parts: currentParts });

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents,
          generationConfig: {
            temperature: 0.8,
            maxOutputTokens: 800
          }
        })
      }
    );

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      console.error('Gemini xatosi:', errText);
      return res.status(502).json({ error: 'AI xizmatidan javob olishda xatolik yuz berdi' });
    }

    const data = await geminiRes.json();
    const reply =
      data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ||
      'Kechirasiz, javob ololmadim. Qaytadan urinib ko\'ring.';

    return res.status(200).json({ reply });
  } catch (err) {
    console.error('Server xatosi:', err);
    return res.status(500).json({ error: 'Kutilmagan server xatoligi' });
  }
}
