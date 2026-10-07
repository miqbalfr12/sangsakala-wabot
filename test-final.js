async function run() {
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': 'AQ.Ab8RN6L1XNpiY3jUqyW-LBwNhhhln07H1zEVcktXh39erDVY2g'
      },
      body: JSON.stringify({ contents: [{ parts: [{ text: 'Balas dengan kata OK saja' }] }] })
    });
    const text = await res.text();
    console.log('STATUS:', res.status);
    console.log('BODY:', text);
  } catch (e) { console.error(e); }
}
run();
