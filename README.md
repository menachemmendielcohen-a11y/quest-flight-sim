# סימולטור טיסה ל-Quest 3S

רץ בדפדפן של המשקפיים (WebXR), בלי התקנה מחנות.

## לטיסה

פתח בדפדפן של ה-Quest ולחץ "כניסה ל-VR":

**https://menachemmendielcohen-a11y.github.io/quest-flight-sim/**

אותו קישור עובד גם במחשב, עם מקלדת ועכבר.

## הרצה מקומית (לפיתוח)

**Wi-Fi:** הפעל `start-wifi.cmd`, ופתח בדפדפן של ה-Quest את הכתובת שמופיעה בחלון (מתחילה ב-https).
בפעם הראשונה מופיעה אזהרת אישור: Advanced ואז Proceed. המחשב והמשקפיים צריכים להיות באותה רשת.
האישור לא נמצא במאגר. ליצירת אישור חדש, בתיקיית הפרויקט:

```sh
mkdir cert
openssl req -x509 -newkey rsa:2048 -nodes -keyout cert/key.pem -out cert/cert.pem -days 825 -subj "/CN=flight-sim.local"
```

**USB:** הפעל `start-usb.cmd` כשהכבל מחובר. דורש מצב מפתח (Developer Mode) במשקפיים.

**במחשב:** `node server.mjs` ואז http://localhost:8080

## מבנה

| קובץ | תפקיד |
| --- | --- |
| `app/src/physics.js` | מודל הטיסה |
| `app/src/world.js` | האי: גבהים, כבישים, עיר, טבעות |
| `app/src/terrain.js`, `atmosphere.js`, `scenery.js` | קרקע, שמיים, עצים, בניינים, שדות תעופה |
| `app/src/aircraft.js` | המטוס, הקוקפיט והמכשירים |
| `app/src/input.js`, `ui.js`, `game.js`, `audio.js` | שלטים, תפריט, משימות, צליל |
| `tests/` | `npm test` |
| `dev/serve.mjs` | דף בדיקה עם אמולטור Quest של Meta. דורש את החבילה `iwer` 2.10.0 פרוסה ב-`dev/lib/iwer` |

three.js 0.186.1 (MIT) נמצא ב-`app/vendor`.

האתר מוגש מהענף `gh-pages`, שהוא התיקייה `app` בלבד. לעדכון: `git subtree split --prefix app -b gh-pages` ואז `git push -f origin gh-pages`.
