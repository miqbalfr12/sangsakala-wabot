const https = require('https');
const data = JSON.stringify({ contents: [{ parts: [{ text: 'Hello' }] }] });
const options = {
  hostname: 'generativelanguage.googleapis.com',
  path: '/v1beta/models/gemini-flash-latest:generateContent?key=AQ.Ab8RN6L1XNpiY3jUqyW-LBwNhhhln07H1zEVcktXh39erDVY2g',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': data.length
  }
};
const req = https.request(options, (res) => {
  let d = '';
  res.on('data', chunk => d += chunk);
  res.on('end', () => console.log('HTTP', res.statusCode, d));
});
req.on('error', console.error);
req.write(data);
req.end();
