const GEMINI_API_KEY = "AIzaSyC70Wbt4_g-_kKhDBk1vJ0UGFsl4h8iS38";
const GEMINI_MODEL = "gemini-2.5-flash";
const EMBED_MODEL = "gemini-embedding-001";
const SUPABASE_URL = "https://uocxibzyxnornfxoyijf.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVvY3hpYnp5eG5vcm5meG95aWpmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4MTE4MjAsImV4cCI6MjA5MjM4NzgyMH0.JLvxUmy9G6ip5szhI2u6CeUTOCpgP2jOi3rBPEp0BVg";

const VALID_DAYS = ["monday","tuesday","wednesday","thursday","friday","saturday","sunday"];

var db = null;
var sessionHistory = [];
var currentUserEmail = null;

function initSupabase() {
    db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
}

function getCurrentUserEmail() {
    const el = document.getElementById("current-user-email");
    return el ? el.value : null;
}

async function dbInsert(table, row) {
    try { await db.from(table).insert(row); }
    catch (err) { console.warn(`DB insert (${table}):`, err.message); }
}
function validateInput(text) {
    if (!text || text.trim().length < 3)
        return { valid: false, reason: 'Too short — try: "I worked 5 hours on Monday"' };
    if (text.trim().length > 500)
        return { valid: false, reason: "Too long — please keep it concise." };
    if (/^[\d\s\W]+$/.test(text.trim()))
        return { valid: false, reason: 'Please include a day and hours.' };

    const keywords = [
        "hour","hours","hr","hrs","work","worked","day","week","today","yesterday",
        "monday","tuesday","wednesday","thursday","friday","saturday","sunday",
        "total","summary","log","logged","how many","what","show","did i",
        "overtime","time","shift","morning","afternoon","evening","billable",
        "non-billable","leave","project","task","note"
    ];
    if (!keywords.some(kw => text.toLowerCase().includes(kw)))
        return { valid: false, reason: 'I only track work hours. Try: "I worked 6 hours on Friday"' };

    return { valid: true };
}

async function embedText(text) {
    try {
        const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:embedContent?key=${GEMINI_API_KEY}`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    model: `models/${EMBED_MODEL}`,
                    content: { parts: [{ text }] }
                })
            }
        );
        const data = await res.json();
        if (data.error) { console.warn("Embed error:", data.error.message); return null; }
        return data.embedding?.values || null;
    } catch (err) {
        console.warn("Embed failed:", err.message);
        return null;
    }
}

async function extractAndStore(userMessage, meta = {}) {
    const msg = userMessage.toLowerCase();
    const found = [];
    let m;

    const p1 = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\s*(?:on\s+|for\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)/gi;
    while ((m = p1.exec(msg)) !== null)
        found.push({ day: m[2].charAt(0).toUpperCase() + m[2].slice(1), hours: parseFloat(m[1]) });

    const p2 = /(monday|tuesday|wednesday|thursday|friday|saturday|sunday)[:\s]+(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)/gi;
    while ((m = p2.exec(msg)) !== null)
        found.push({ day: m[1].charAt(0).toUpperCase() + m[1].slice(1), hours: parseFloat(m[2]) });

    const seen = {};
    const valid = found.filter(e => {
        if (seen[e.day] || e.hours < 0 || e.hours > 24) return false;
        seen[e.day] = true;
        return true;
    });

    if (valid.length === 0) return;

    for (const entry of valid) {
        const embedding = await embedText(`${entry.day}: ${entry.hours} hours`);
        const record = {
            hours: entry.hours,
            raw_message: userMessage,
            user_email: currentUserEmail,
            category: meta.category || "Billable",
            project_name: meta.project || null,
            notes: meta.notes || null,
            entry_date: meta.entry_date || null,
            ...(embedding ? { embedding: `[${embedding.join(",")}]` } : {})
        };

        let query = db
            .from("work_entries")
            .select("id")
            .ilike("day", entry.day)
            .eq("user_email", currentUserEmail);

if (meta.entry_date) {
    query = query.eq("entry_date", meta.entry_date);
} 

const { data: existing } = await query.maybeSingle();

        if (existing) {
            await db.from("work_entries").update(record).eq("id", existing.id);
        } else {
            await db.from("work_entries").insert({ day: entry.day, ...record });
        }
    }
}

async function retrieveContext() {
    const { data } = await db
        .from("work_entries")
        .select("day, hours, category, project_name, notes, entry_date")
        .eq("user_email", currentUserEmail)
        .order("created_at", { ascending: true });
    return data || [];
}

function buildSystemPrompt(entries) {
    const total = entries.reduce((sum, d) => sum + (d.hours || 0), 0);
    const context = entries.length === 0
        ? "No work hours have been logged yet."
        : entries.map((d, i) => {
            let line = `[Entry ${i + 1}] ${d.day}: ${d.hours} hours`;
            if (d.category) line += ` | Category: ${d.category}`;
            if (d.project_name) line += ` | Project: ${d.project_name}`;
            if (d.notes) line += ` | Notes: ${d.notes}`;
            if (d.entry_date) line += ` | Date: ${d.entry_date}`;
            return line;
          }).join("\n");

    const today = new Date();
    const dateStr = today.toLocaleDateString("en-AU", {
        weekday: "long", year: "numeric", month: "long", day: "numeric"
    });

    return `You are WorkLog, a work hours tracking assistant for ${currentUserEmail}.

TODAY'S DATE: ${dateStr}

== STORED WORK HOURS ==
${context}
TOTAL HOURS (all entries): ${total}
== END ==

STRICT RULES:
1. NEVER invent, guess or calculate hours not in the list above.
2. When confirming a log, ONLY say the day and hours the user just mentioned.
3. For totals of ALL hours, use the TOTAL HOURS value shown above.
4. For "this week" queries: sum ONLY days in the current week (Mon–Sun).
5. If a day is not listed above, say you have no record for it.
6. You can reference project names, categories, and notes when answering.
7. Keep responses short and accurate.
8. Only answer questions related to work hour tracking.`;
}

async function submitLogForm() {
    const date = document.getElementById("log-date").value;
    const hours = document.getElementById("log-hours").value;
    const day = document.getElementById("log-day").value;
    const category = document.getElementById("log-category").value;
    const project = document.getElementById("log-project").value.trim();
    const notes = document.getElementById("log-notes").value.trim();

    if (!hours || !day) {
        alert("Please fill in at least the day and hours.");
        return;
    }

    let message = `I worked ${hours} hours on ${day}`;
    if (category) message += `, category: ${category}`;
    if (project) message += `, project: ${project}`;
    if (notes) message += `, notes: ${notes}`;
    if (date) message += `, date: ${date}`;

    document.getElementById("log-date").value = "";
    document.getElementById("log-hours").value = "";
    document.getElementById("log-project").value = "";
    document.getElementById("log-notes").value = "";

    toggleLogForm(false);

    await sendMessageText(message, { category, project, notes, entry_date: date || null });
}

function toggleLogForm(forceOpen) {
    const panel = document.getElementById("log-form-panel");
    const isOpen = panel.classList.contains("open");
    if (forceOpen === false || isOpen) {
        panel.classList.remove("open");
    } else {
        panel.classList.add("open");
    }
}

async function sendMessage() {
    const input = document.getElementById("user-input");
    const userText = input.value.trim();
    if (!userText) return;
    input.value = "";
    await sendMessageText(userText, {});
}

async function sendMessageText(userText, meta) {
    const validation = validateInput(userText);
    if (!validation.valid) {
        showValidationError(validation.reason);
        return;
    }

    setInputEnabled(false);
    setStatus("thinking");
    addMessage(userText, "user");

    sessionHistory.push({ role: "user", parts: [{ text: userText }] });

    await Promise.all([
        dbInsert("chat_history", { role: "user", content: userText, user_email: currentUserEmail }),
        extractAndStore(userText, meta)
    ]);

    const entries = await retrieveContext();
    const systemPrompt = buildSystemPrompt(entries);
    renderRAG(entries);

    const loadingEl = addMessage("Thinking", "assistant loading dot-anim");

    try {
        const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    system_instruction: { parts: [{ text: systemPrompt }] },
                    contents: sessionHistory
                })
            }
        );

        const data = await res.json();
        const reply = data.candidates?.[0]?.content?.parts?.[0]?.text;

        if (!reply) {
            loadingEl.remove();
            addMessage("No response received. Please try again.", "assistant");
            sessionHistory.pop();
            setStatus("ready");
            setInputEnabled(true);
            return;
        }

        loadingEl.remove();
        addMessage(reply, "assistant");
        sessionHistory.push({ role: "model", parts: [{ text: reply }] });
        await dbInsert("chat_history", { role: "assistant", content: reply, user_email: currentUserEmail });

        const refreshed = await retrieveContext();
        renderRAG(refreshed);

    } catch (err) {
        loadingEl.remove();
        addMessage("Something went wrong. Please try again.", "assistant");
        sessionHistory.pop();
        console.error(err);
    }

    setStatus("ready");
    setInputEnabled(true);
    document.getElementById("user-input").focus();
}

async function loadChatHistory() {
    try {
        const { data } = await db
            .from("chat_history")
            .select("role, content")
            .eq("user_email", currentUserEmail)
            .order("created_at", { ascending: true });

        if (!data || data.length === 0) return;

        const recent = data.slice(-20);
        document.getElementById("chat-box").innerHTML = "";
        recent.forEach(row => {
            addMessage(row.content, row.role === "user" ? "user" : "assistant");
        });
    } catch (err) {
        console.warn("Load history error:", err.message);
    }
}

function renderRAG(entries) {
    const total = entries.reduce((sum, e) => sum + (e.hours || 0), 0);
    document.getElementById("stat-entries").textContent = entries.length;
    document.getElementById("stat-hours").textContent = total.toFixed(1);

    const projects = {};
    entries.forEach(e => {
        const key = e.project_name || "— No Project —";
        if (!projects[key]) projects[key] = { hours: 0, entries: [] };
        projects[key].hours += e.hours || 0;
        projects[key].entries.push(e);
    });

    const el = document.getElementById("rag-documents");
    if (entries.length === 0) {
        el.innerHTML = `<p class="empty-state">Nothing logged yet.</p>`;
        return;
    }

    el.innerHTML = Object.entries(projects).map(([name, data]) => `
        <div class="project-group">
            <div class="project-header">
                <span class="project-name">📁 ${name}</span>
                <span class="project-hours">${data.hours.toFixed(1)}h</span>
            </div>
            ${data.entries.map(e => `
                <div class="rag-doc">
                    <span class="entry-day">${e.day}</span>
                    <span class="entry-hrs">${e.hours}h</span>
                    ${e.category ? `<span class="entry-tag">${e.category}</span>` : ""}
                </div>
            `).join("")}
        </div>
    `).join("");
}
async function clearAll() {
    if (!confirm("Delete all your stored hours and conversation history?")) return;
    await db.from("work_entries").delete().eq("user_email", currentUserEmail);
    await db.from("chat_history").delete().eq("user_email", currentUserEmail);
    sessionHistory = [];
    document.getElementById("chat-box").innerHTML = "";
    addMessage("All your data has been cleared. You can start fresh.", "assistant");
    renderRAG([]);
}

function addMessage(text, senderClass) {
    const chatBox = document.getElementById("chat-box");
    const wrap = document.createElement("div");
    wrap.className = `message ${senderClass}`;

    const meta = document.createElement("div");
    meta.className = "message-meta";
    meta.textContent = senderClass.includes("user") ? "You" : "WorkLog AI";
    wrap.appendChild(meta);

    const body = document.createElement("div");
    body.className = "message-body";
    if (senderClass.includes("dot-anim")) body.classList.add("dot-anim");
    body.textContent = text;
    wrap.appendChild(body);

    chatBox.appendChild(wrap);
    chatBox.scrollTop = chatBox.scrollHeight;
    return wrap;
}

function showValidationError(reason) {
    const input = document.getElementById("user-input");
    input.style.borderColor = "var(--red)";
    input.style.boxShadow = "0 0 0 3px rgba(244,91,91,0.15)";
    input.placeholder = reason;
    setTimeout(() => {
        input.style.borderColor = "";
        input.style.boxShadow = "";
        input.placeholder = 'e.g. "I worked 6 hours on Monday"';
    }, 3000);
}

function setStatus(state) {
    const dot = document.getElementById("status-dot");
    const text = document.getElementById("status-text");
    dot.classList.toggle("thinking", state === "thinking");
    text.textContent = state === "thinking" ? "Thinking…" : "Ready";
}

function setInputEnabled(enabled) {
    document.getElementById("user-input").disabled = !enabled;
    document.getElementById("send-btn").disabled = !enabled;
}

document.addEventListener("DOMContentLoaded", async () => {
    initSupabase();
    currentUserEmail = getCurrentUserEmail();

    if (!currentUserEmail) {
        window.location.href = "/Account/Login";
        return;
    }

    await loadChatHistory();
    const entries = await retrieveContext();
    renderRAG(entries);

    document.getElementById("user-input").addEventListener("keydown", e => {
        if (e.key === "Enter") sendMessage();
    });
});