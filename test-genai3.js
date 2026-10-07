const { GoogleGenAI } = require('@google/genai');
const ai = new GoogleGenAI({ apiKey: 'AQ.Ab8RN6L1XNpiY3jUqyW-LBwNhhhln07H1zEVcktXh39erDVY2g' });
ai.models.generateContent({ model: 'gemini-flash-latest', contents: 'Hi' })
  .then(res => console.log("SUCCESS:", res.text))
  .catch(err => {
    console.error("ERROR CAUGHT:");
    console.error(JSON.stringify(err, null, 2));
  });
