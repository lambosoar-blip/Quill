# Elena GF

Elena as the user's girlfriend: a second iPhone web app beside `elena/`, at `/Quill/elena-gf/`. Elena herself is unchanged. Read `elena/README.md` first; only the differences are here.

- **Character** (`PERSONA` in `src/main.js`): the two are already a couple. She is openly affectionate and flirts freely, and keeps Elena's wit and her own opinions. She stays sensual rather than explicit, never uses jealousy or guilt, is glad of the other people in the user's life, and is candid about being an AI. She does not invent a shared past; the user can write it in **Things I remember**.
- **Models**: Willow or Juniper on the phone, or Gemini online with the user's own key. There is no DeepSeek.
- **Shared files**: her face, the Gemini code, the base style and the model library are loaded from `../elena/`, so a change there reaches both apps. Bump `VERSION` in both `sw.js` files when one changes.
- **Her own things**: conversation, notes, Gemini key and settings are kept apart from Elena's (database `elenagf-local-db`, flags `elenagf.`, caches `elenagf-`). A backup from Elena can be restored here.
- **Downloaded models** are shared with Elena and Hush inside the same browser. A Home Screen icon has storage of its own, so there the model is downloaded again.
