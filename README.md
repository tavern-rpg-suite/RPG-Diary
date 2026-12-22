# 📓 RPG Diary & Memory

<p>
<img width="1774" height="887" alt="b3275182-71c9-4eca-b01e-16618888cb74" src="https://github.com/user-attachments/assets/f3dfde0e-17e2-4c2a-b01e-16618888cb74" />
</p>

An extension for SillyTavern designed to give your roleplay persistent **long-term memory** and an illustrated in-world chronicle.

It maintains a third-person memory dossier, first-person diary entries written from the character's point of view, and structured records of **people, events, locations, gifts, glossary terms, and private notes**. Relevant facts are woven back into the prompt automatically so characters keep their history, secrets, obligations, and relationships even when the context fills up or you start a fresh chat.

Part of the **Tavern RPG Suite**, with native cross-module integration for **RPG Status Bar + Bonds**, **RPG Phone**, **RPG Scene Card**, **RPG Map & Locations Engine**, **RPG Vitals**, and **Tavern RPG Suite Hub**.

**Current Version:** 3.10.1

---
## 🚀 Installation

### How to Install
* **Via SillyTavern:** Go to *Extensions* ➡️ *Install extension* ➡️ Paste this repository's URL.
* **Manually:** Clone or extract the folder into `SillyTavern/data/<user>/extensions/` and reload the application.

### Setup
1. Open the extension settings and check **Enable Diary**.
2. Configure an OpenAI-compatible API (such as OpenRouter, LM Studio, or KoboldCpp) with your API URL, key, and preferred model — or leave them blank to automatically reuse your configuration from **Tavern RPG Suite Hub** or sibling Tavern RPG Suite extensions.
3. A **book icon** will appear in active chats (or inside the **Tavern Suite Menu** / **RPG Living Scene** HUD if installed). Click it to open the diary, and drag the header to reposition it.

### Requirements & Optional Companions
* A recent version of SillyTavern.
* An OpenAI-compatible API for summarization, entry writing, continuity checks, and compression (local endpoints like LM Studio / KoboldCpp automatically use smart retry queues if busy).
* *(Optional)* **Tavern RPG Suite** companions (listed below) unlock live time, weather, location, health, relationship, and phone-diary bridges. Everything also works standalone.

---

## 🔗 Tavern RPG Suite Integrations

RPG Diary seamlessly connects with other installed extensions from the **Tavern RPG Suite** when present:

* ❤️ **RPG Status Bar + Bonds (`window.BONDS.relations`)** — Displays live relationship readouts directly on the **People** page (stage, current mood, mutual feelings, conflict indicator, and relationship level), gently syncs relationship levels during summarization, and automatically avoids duplicating relationship scores in the prompt once Bonds already tracks them.
* 📱 **RPG Phone (`window.RPG.diary` external diaries)** — Phone contacts and group message threads can open and keep their own isolated **External Diaries** directly inside the Diary book interface, complete with separate entries, records, and summarization, without mixing with the main roleplay chat.
* 🗓️ **RPG Scene Card (`window.RPG.scene` & `window.RPG.world`)** — Stamps every entry, summary, and memory chunk with accurate in-game day, date, time, weather, and active characters; enables automatic day-by-day summarization and scheduled diary entries.
* 🗺️ **RPG Map & Locations Engine** — Shares location context and lets discovered or secret places stay coordinated across modules.
* 🩺 **RPG Vitals (`window.RPG.vitals`)** — Passes the character's current health and active conditions/wounds into first-person diary writing so entries naturally reflect how they feel.
* 🧩 **Tavern RPG Suite Hub** — Shares unified API and Embeddings settings, plus lets you toggle extensions, monitor background tasks, and jump between Suite tools from one place.

---

## 🛠️ Main Features & Actions

| Button | Action |
| :--- | :--- |
| ✨ **Summarize chat** | **Incremental update** — scans only messages added since the last summary and merges new facts into the existing memory and dossier (Recommended). |
| 🔄 **Full re-summarize** | **Complete rebuild** — re-reads the entire chat from message #1 to rebuild the memory and records from scratch. |
| ✍️ **Write entry (AI)** | Writes a short first-person diary entry from the focus character's perspective about the latest scene (uses RPG Vitals & Scene Card data if present). |
| ⚠️ **Check** | **Continuity check** — compares the recent scene against saved facts and flags potential contradictions (forgotten secrets, broken promises, wrong places/items, or retired characters). |
| 🔀 **Merge** | Combines two or more saved memories (from the library or different chats) into a single unified memory dossier. |
| ➡️ **Continue from...** | Imports a saved memory and its full dossier (and optionally past scenes/entries) into the current chat to continue a story cleanly. |
| ➕ **Add** | Manually add a custom diary entry, NPC, event, location, gift, or glossary term. |
| 🗜️ **Compact** *(Memory / Cards / Seasons)* | Condenses verbose long-term memory, character notes, or season blocks into a tighter summary while guarding key facts, names, and numbers — opens a draft preview before applying, and keeps previous versions so you can roll back anytime. |
| 👁️ **To AI** *(Memory tab)* | **Injection Inspector** — shows the exact memory block currently sent to the AI, with a per-section size breakdown, approximate token count, and one-click copy. |

*Note: Long chat logs are processed in manageable chunks automatically, and duplicate records are avoided by updating and enriching existing cards instead of creating copies.*

---

## 🗂️ Core Tabs

* 📔 **Diary** — Illustrated first-person chronicle with leather cover, page-flip animations, entry timeline, mood/location tags, and image attachments.
* 🧠 **Memory** — The full long-term memory sent to the AI, word count & message coverage tracker, **Lock text** toggle (protects manual edits while still updating dossiers), **Compact** review tool, **To AI** injection inspector, **Version History**, automatic **Dossier Snapshots** (full rollbacks before each summary/merge without touching portraits), and the cross-chat **Saved Memories Library** (with per-volume **RAG** toggles).
* 📚 **Seasons** — Dedicated archive & permanent lore tab for multi-season campaigns. Store closed arcs, core rules, canon, or character dynamics safely away from automatic summarization overwrites. Each block can be switched live between **Always in AI**, **On topic (RAG)**, or **Book only**, and **From Memory** creates a new block prefilled with your current summary.
* 👥 **People** — Unified tab combining your main **Bond** (trust meter, drift sparkline, historical peak warning) and **NPCs** (appearance, how you met, notes, **aliases**, **Compact** note compression with version history, drift sparkline, and live **Bonds** readout when installed). *Can also be split back into separate Bonds and NPCs tabs in settings.*
* 📅 **Events** — Chronological log of plot beats with timestamps, locations, participants, and causes/consequences.
* 📍 **Locations** — Grid of visited places with descriptions and automatic icons.
* 🎁 **Gifts** — Log of exchanged items, directions, givers/receivers, dates, and reasons.
* 📖 **Glossary & Notes** — World terms/lore definitions alongside private **Notes** (kept hidden from the AI prompt unless enabled in settings).

*Every tab supports live search, custom image/portrait uploads (with automatic compression), manual editing, 📌 pinning, and 🕰️ marking records as Outdated (with **All / Active / Outdated** quick filters on People and Events).*

---

## ❤️ Relationship & Bond Tracking
<img width="763" height="542" alt="Screenshot_3" src="https://github.com/user-attachments/assets/7e0e3837-b99b-4206-a43e-ffa97447c09b" />

* **Bond Meter & Sparklines:** Tracks how the focus character and key NPCs feel over time, highlighting historical peaks so sudden relationship drops or regressions are spotted immediately.
* **Who is here Cards:** Automatically surfaces full descriptions of NPCs currently present in the scene or mentioned nearby.
* **Live Bonds Integration:** Pulls real-time relationship nuances from **RPG Status Bar + Bonds** without duplicating scores.

---

## 📌 Pinning & 🕰️ Outdated Facts

* **📌 Pin:** Pinned records are treated as core truths and injected into the AI's prompt on **every turn** (ideal for disguises, contracts, permanent injuries, or core secrets).
* **🕰️ Outdated Facts:** Facts that are no longer true (paid-off debts, lifted rules, resolved threats, destroyed locations) can be marked outdated automatically during summarization or toggled manually — preserving them in the book for history while keeping them out of the AI prompt.

---

## 🔍 Retrieval & Context Injection

RPG Diary builds a focused memory block and injects it into the prompt at your preferred position: **At depth** (customizable chat depth), **At the top** (system header), or **Both**. You can also toggle individual dossier categories (**Bond**, **Events**, **People**, **Gifts**, **Places**, **Glossary**, **Seasons**, **Long-term memory**, **Private notes**) and opt into **in-chat depth placement** so local models keep prompt caches intact.

### How context is selected each turn:
1. **Pinned Facts & Relationship Anchors:** Core pinned facts and relevant trust statuses.
2. **Scene Presence (`Who is here`):** Descriptions of characters active in the current scene.
3. **Entity Triggers:** Automatically brings in dossier cards mentioned in recent chat messages.
4. **Smart Retrieval (BM25 + Optional Vector RAG & AI Rerank):** Matches relevant events, entries, and past scenes by keywords (with Russian/English stemming) or semantic embeddings (cached persistently in IndexedDB), deduplicated against what is already in the summary or visible chat window.
5. **Raw Scene Recall:** Indexes older chat segments cleanly along scene boundaries so past dialogue can be recalled when needed.

---

## 🌐 Languages, Display & Portability

* **Full Bilingual UI (`EN / RU`) & Output Language:** Switch the interface between **English** and **Русский** live, and optionally choose whether AI summaries and entries follow the UI language or use a separate output language.
* **Responsive Book & Mobile View:** Adjustable book scale on desktop and a smooth one-page flip view on narrow/mobile screens.
* **Chat Portability (`Continue from...` & Auto-Carry):** Carry memories manually or automatically into new chats (*Off*, *Same Character Only*, or *Any Chat*), with optional verbatim scene archive transfer.
* **Backup (`Import / Export`):** Save or restore a single chat's diary or export all chats and your entire memory library as a JSON backup.
* **Automation & Group Chats:** Auto-summarize when an in-game day changes or every *N* messages (works even without Scene Card), with full support for group chats and customizable focus characters.

---
## ✨ Screenshots

<img width="1902" height="865" alt="Preview- RPG-Diary" src="https://github.com/user-attachments/assets/927ed929-6b8a-490d-9d65-c016528d6a8f" />
<img width="1881" height="862" alt="Screenshot_23" src="https://github.com/user-attachments/assets/9731d919-2c47-450f-99e2-41da71bdeb19" />
