// Clinic relay v4 (v3 + instant small changes pushed straight to connected devices) / v3 (v2 + instant push to connected devices when a backup changes) - Cloudflare Worker + Durable Object (SQLite). Stores only ENCRYPTED messages.
// Each clinic (box) gets its own Durable Object. The PC keeps one idle WebSocket (no polling); the phone waits briefly for the answer.
const H = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"Content-Type","Access-Control-Allow-Methods":"GET,POST,OPTIONS"};
const J = (o, s=200) => new Response(JSON.stringify(o), {status:s, headers:{...H,"Content-Type":"application/json"}});

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, {status:204, headers:H});
    const p = new URL(req.url).pathname.split("/").filter(Boolean);
    if (p[0] === "ping") return J({ok:true, name:"Clinic Relay", v:4});
    if (p[0] === "clinics") {                                   // CMS: read the clinics list through the relay (works even where supabase is blocked)
      try { const SK = "sb_publishable_yjsRYa15dqswfao0ds9Eiw_FosI_2Bu", r = await fetch("https://pnjzjhyhvswqvxodfupp.supabase.co/rest/v1/rpc/clinics", {method:"POST", headers:{apikey:SK, Authorization:"Bearer "+SK, "Content-Type":"application/json"}, body:"{}"});
        return new Response(await r.text(), {status:r.status, headers:{...H, "Content-Type":"application/json"}}); } catch (e) { return J({error:String(e)}, 502); }
    }
    if (p[0] === "acct" || (p[0] === "admin" && p[1] === "acct")) return env.BOX.get(env.BOX.idFromName("acct-v1")).fetch(req);   // email recovery + admin (own Durable Object)
    if (!/^[a-f0-9]{64}$/.test(p[1]||"")) return J({error:"bad box"}, 400);
    const stub = env.BOX.get(env.BOX.idFromName(p[1]));
    return stub.fetch(req);
  }
};


const CMS_PUB = {"kty":"EC","crv":"P-256","x":"oAxg8XA5NvjXLSq2V_Hi4zp-jJLYvrlS4xIKBMSiClc","y":"WoEcXXry-xNDk_T6hp0tSAH17k3bP1sSH5wdP1IhlDI"};
const b64u = t => { t = t.replace(/-/g, "+").replace(/_/g, "/"); while (t.length % 4) t += "="; return Uint8Array.from(atob(t), c => c.charCodeAt(0)); };
const sha = async t => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map(x => x.toString(16).padStart(2, "0")).join("");
const rnd = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => x.toString(16).padStart(2, "0")).join("");
async function adminOk(b, p) {                           // CMS-signed admin commands (ECDSA P-256); only the CMS private key can sign
  try {
    if (!b || !b.sig || !(Math.abs(Date.now() - b.ts) < 300000)) return false;
    const k = await crypto.subtle.importKey("jwk", CMS_PUB, {name:"ECDSA", namedCurve:"P-256"}, false, ["verify"]);
    return await crypto.subtle.verify({name:"ECDSA", hash:"SHA-256"}, k, b64u(b.sig), new TextEncoder().encode([b.act, p[1], b.cid || "", b.ts].join("|")));
  } catch (e) { return false; }
}

export class Box {
  constructor(state, env) {
    this.env = env; this.ctx = state; this.st = state.storage; this.owait = {};
    try { state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); } catch (e) {}
  }
  async putBig(k, t) { const CH = 900000, n = Math.max(1, Math.ceil(t.length / CH)); await this.delBig(k); for (let i = 0; i < n; i++) await this.st.put(k + "#" + i, t.slice(i * CH, (i + 1) * CH)); await this.st.put(k, n); }
  async getBig(k) { const n = await this.st.get(k); if (!n) return null; let s = ""; for (let i = 0; i < n; i++) { const c = await this.st.get(k + "#" + i); if (c == null) return null; s += c; } return s; }
  async delBig(k) { const n = await this.st.get(k); if (n) { for (let i = 0; i < n; i++) await this.st.delete(k + "#" + i); await this.st.delete(k); } }
  webSocketMessage() {}
  webSocketClose(ws) { try { ws.close(); } catch (e) {} }
  async alarm() { try { for (const s of this.ctx.getWebSockets()) { try { s.close(1000, "expired"); } catch (e) {} } } catch (e) {} await this.st.deleteAll(); }
  async fetch(req) {
    const p = new URL(req.url).pathname.split("/").filter(Boolean), dev = p[2];
    if (p[0] === "acct") return this.acct(req, p);
    if (p[0] === "admin") return this.admin(req, p);
    if (this.lk === undefined) this.lk = (await this.st.get("lock")) || "";
    if (this.lk) return J({error:this.lk === "banned" ? "deleted" : "locked"}, 423);      // account locked / permanently deleted by the developer
    if (p[0] === "ws") {                                     // PC keeps one idle (hibernating) socket; we poke it when a phone posts
      if (req.headers.get("Upgrade") !== "websocket") return J({error:"ws only"}, 426);
      const pr = new WebSocketPair(); this.ctx.acceptWebSocket(pr[1]); try { pr[1].send("hi:4"); } catch (e) {}
      return new Response(null, {status:101, webSocket:pr[0]});
    }
    if (p[0] === "bk") {                                     // encrypted full backup, stored in chunks; last 2 versions kept
      if (p[2] === "put" && req.method === "POST") {
        const u = new URL(req.url).searchParams, id = u.get("id") || "", n = +u.get("n"), tot = +u.get("total"), ts = +u.get("ts") || Date.now();
        if (!/^[a-z0-9]{4,24}$/.test(id) || !(n >= 0) || !(tot >= 1 && tot <= 60) || n >= tot) return J({error:"bad"}, 400);
        if (u.get("create") === "1" && n === 0 && await this.st.get("bkmeta")) return J({error:"exists"}, 409);   // password already used by someone else
        const bs = u.get("base");                                // compare-and-set: save only if nobody saved in between
        if (bs !== null && n === 0) { const m0 = await this.st.get("bkmeta"); if ((m0 ? m0.id : "-") !== bs) return J({error:"stale"}, 409); }
        const t = await req.text(); if (t.length > 1500000) return J({error:"big"}, 413);
        await this.st.put("bk:" + id + ":" + n, t);
        if (n === tot - 1) {
          const meta = await this.st.get("bkmeta"), prev = await this.st.get("bkprev");
          if (bs !== null && (meta ? meta.id : "-") !== bs) { for (let i = 0; i < tot; i++) await this.st.delete("bk:" + id + ":" + i); return J({error:"stale"}, 409); }
          if (prev) for (let i = 0; i < prev.total; i++) await this.st.delete("bk:" + prev.id + ":" + i);
          if (meta) await this.st.put("bkprev", meta);
          await this.st.put("bkmeta", {id, total: tot, ts});
          const ttl = +u.get("ttl"); if (ttl > 0) await this.st.setAlarm(Date.now() + Math.min(ttl, 172800) * 1000);   // status boxes: wipe everything automatically when the time is up
          for (const s of this.ctx.getWebSockets()) { try { s.send("b:" + id); } catch (e) {} }   // tell every connected device: new data, fetch now
        }
        return J({ok:true});
      }
      if (p[2] === "rec") {                                   // encrypted password-recovery blob (only the recovery code can open it)
        if (req.method === "POST") { if (!(await this.st.get("bkmeta"))) return J({error:"no account"}, 404); const t = await req.text(); if (t.length > 4000) return J({error:"big"}, 413); await this.st.put("rec", t); return J({ok:true}); }
        const t = await this.st.get("rec"); return t ? new Response(t, {headers:{...H, "Content-Type":"text/plain"}}) : J({error:"none"}, 404);
      }
      if (p[2] === "del" && req.method === "POST") {          // delete this clinic account completely
        for (const s of this.ctx.getWebSockets()) { try { s.close(1000, "deleted"); } catch (e) {} }
        await this.st.deleteAll(); return J({ok:true});
      }
      if (p[2] === "vid" && (req.method === "GET" || req.method === "HEAD")) {   // status video: streams the stored chunks as one file with Range support, so playback starts at once
        const id = p[3] || ""; if (!/^[a-z0-9]{4,24}$/.test(id)) return J({error:"bad"}, 400);
        const m0 = await this.st.get("bk:" + id + ":0"); if (m0 == null) return J({none:true}, 404);
        let meta = {}; try { meta = JSON.parse(m0); } catch (e) {}
        const n = +meta.n || 0; if (!(n >= 1 && n < 60)) return J({error:"bad"}, 404);
        const sizes = [], txt = [];
        for (let i = 1; i <= n; i++) { const t = await this.st.get("bk:" + id + ":" + i); if (t == null) return J({none:true}, 404); txt.push(t); const L = t.length, pad = t.endsWith("==") ? 2 : t.endsWith("=") ? 1 : 0; sizes.push(Math.floor(L * 3 / 4) - pad); }
        const total = sizes.reduce((a, b) => a + b, 0), ct = meta.mt || "video/mp4";
        let s0 = 0, e0 = total - 1, code = 200; const rg = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("Range") || "");
        if (rg && (rg[1] !== "" || rg[2] !== "")) { if (rg[1] === "") { s0 = Math.max(0, total - +rg[2]); } else { s0 = +rg[1]; if (rg[2] !== "") e0 = Math.min(total - 1, +rg[2]); } if (s0 > e0 || s0 >= total) return new Response(null, {status:416, headers:{...H, "Content-Range":"bytes */" + total}}); code = 206; e0 = Math.min(e0, s0 + 2097151); }
        const out = new Uint8Array(e0 - s0 + 1); let pos = 0, w = 0;
        for (let i = 0; i < n && w < out.length; i++) { const a1 = pos, b1 = pos + sizes[i] - 1; pos += sizes[i]; if (b1 < s0 || a1 > e0) continue; const bin = atob(txt[i]), f = Math.max(s0, a1), l = Math.min(e0, b1); for (let k = f; k <= l; k++) out[w++] = bin.charCodeAt(k - a1); }
        const hd = {...H, "Access-Control-Expose-Headers":"Content-Range,Accept-Ranges,Content-Length", "Content-Type":ct, "Accept-Ranges":"bytes", "Content-Length":String(out.length), "Cache-Control":"no-store"};
        if (code === 206) hd["Content-Range"] = "bytes " + s0 + "-" + e0 + "/" + total;
        return new Response(req.method === "HEAD" ? null : out, {status:code, headers:hd});
      }
      if (p[2] === "meta") { const m = await this.st.get("bkmeta"); return m ? J(m) : J({none:true}, 404); }
      if (p[2] === "get") { const v = await this.st.get("bk:" + p[3] + ":" + p[4]); return v == null ? J({none:true}, 404) : new Response(v, {headers:{...H,"Content-Type":"text/plain"}}); }
      return J({error:"?"}, 404);
    }
    if ((p[0] === "q" || p[0] === "r" || p[0] === "o") && !/^[a-z0-9]{6,32}$/.test(dev||"")) return J({error:"bad dev"}, 400);
    if (p[0] === "q" && req.method === "POST") {            // phone -> PC
      const t = await req.text(); if (t.length > 20e6) return J({error:"big"}, 413);
      await this.delBig("out:"+dev); await this.putBig("in:"+dev, t);
      for (const s of this.ctx.getWebSockets()) { try { s.send("q"); } catch (e) {} }
      return J({ok:true});
    }
    if (p[0] === "dl" && req.method === "POST") {            // v4: tiny encrypted change, handed straight to every connected device (not stored)
      const t = await req.text(); if (t.length > 400000 || !/^[a-z0-9]{4,24}$/.test(dev||"")) return J({error:"bad"}, 400);
      for (const s of this.ctx.getWebSockets()) { try { s.send("d:" + dev + ":" + t); } catch (e) {} }
      return J({ok:true});
    }
    if (p[0] === "poll") return J({items: await this.items()});   // PC polls (no waiting: keeps the free quota small)
    if (p[0] === "r" && req.method === "POST") {             // PC -> phone
      const t = await req.text(); if (t.length > 20e6) return J({error:"big"}, 413);
      await this.putBig("out:"+dev, t); await this.delBig("in:"+dev);
      const w = this.owait[dev] || []; delete this.owait[dev]; w.forEach(f => f());
      return J({ok:true});
    }
    if (p[0] === "o") {                                      // phone: waits up to 15s for the answer
      let v = await this.getBig("out:"+dev);
      if (!v) { await new Promise(r => { const f = () => { clearTimeout(tm); r(); }; const tm = setTimeout(r, 15000); (this.owait[dev] = this.owait[dev] || []).push(f); }); v = await this.getBig("out:"+dev); }
      return v ? new Response(v, {headers:{...H,"Content-Type":"application/json"}}) : J({none:true}, 404);
    }
    return J({error:"?"}, 404);
  }
  async admin(req, p) {
    let b = null; try { b = await req.json(); } catch (e) {}
    if (req.method !== "POST" || !(await adminOk(b, p))) return J({error:"denied"}, 403);
    if (p[1] === "acct") {                                   // remove an account's email registration
      if (b.act !== "unreg") return J({error:"?"}, 400);
      const h = await this.st.get("ce:" + b.cid); if (h) { await this.st.delete("em:" + h); await this.st.delete("ce:" + b.cid); }
      return J({ok:true});
    }
    const cur = (await this.st.get("lock")) || "";
    if (b.act === "status") return J({ok:true, lock:cur});
    if (b.act === "lock") { if (cur !== "banned") { await this.st.put("lock", "locked"); this.lk = "locked"; } for (const s of this.ctx.getWebSockets()) { try { s.close(1000, "locked"); } catch (e) {} } return J({ok:true, lock:cur === "banned" ? "banned" : "locked"}); }
    if (b.act === "unlock") { if (cur === "locked") { await this.st.delete("lock"); this.lk = ""; } return J({ok:true, lock:cur === "banned" ? "banned" : ""}); }
    if (b.act === "delete") { for (const s of this.ctx.getWebSockets()) { try { s.close(1000, "deleted"); } catch (e) {} } await this.st.deleteAll(); await this.st.put("lock", "banned"); this.lk = "banned"; return J({ok:true, lock:"banned"}); }
    return J({error:"?"}, 400);
  }
  async acct(req, p) {                                       // email recovery: register a mail, OTP by AgentMail, show ID+password after verification
    const env = this.env, secret = env.ACCT_SECRET || "f008f0af739825b09eced15c6de96a4a18b73d1bc2f476a6";
    if (!secret) return J({error:"not configured"}, 503);
    if (req.method !== "POST") return J({error:"post"}, 405);
    let b = null; try { b = await req.json(); } catch (e) {}
    if (!b) return J({error:"bad"}, 400);
    const email = String(b.email || "").trim().toLowerCase();
    if (email.length > 254 || !/^[a-z0-9._%+\-]{1,64}@[a-z0-9.\-]{1,190}\.[a-z]{2,}$/.test(email)) return J({error:"bad email"}, 400);
    const h = await sha("em|" + email), now = Date.now();
    const kb = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret + "|acct-v1"));
    const key = await crypto.subtle.importKey("raw", kb, "AES-GCM", false, ["encrypt", "decrypt"]);
    const enc = async t => { const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM", iv}, key, new TextEncoder().encode(t))), o = new Uint8Array(12 + c.length); o.set(iv); o.set(c, 12); return btoa(String.fromCharCode(...o)); };
    const dec = async t => { const u = Uint8Array.from(atob(t), c => c.charCodeAt(0)); return new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM", iv:u.subarray(0, 12)}, key, u.subarray(12))); };
    const goodId = c => typeof c === "string" && /^[A-Za-z0-9\-]{3,40}$/.test(c), goodPw = w => typeof w === "string" && w.length >= 1 && w.length <= 200;
    if (p[1] === "otp") {
      const mode = b.mode === "rec" ? "rec" : "reg";
      if (mode === "rec" && !(await this.st.get("em:" + h))) return J({error:"noreg"}, 404);
      const ih = await sha("ip|" + (req.headers.get("CF-Connecting-IP") || "x"));
      const a1 = ((await this.st.get("rl:" + h)) || []).filter(t => now - t < 864e5), a2 = ((await this.st.get("rl:" + ih)) || []).filter(t => now - t < 864e5);
      if (a1.length >= 4) return J({error:"limit", wait:Math.ceil((a1[0] + 864e5 - now) / 3600000)}, 429);      // 4 codes per 24 hours per email
      if (a2.length >= 12) return J({error:"limit", wait:Math.ceil((a2[0] + 864e5 - now) / 3600000)}, 429);
      const code = String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000)), salt = rnd(8);
      if (!env.BREVO_KEY && !env.AGENTMAIL_KEY) return J({error:"nokey", detail:"BREVO_KEY یا AGENTMAIL_KEY سیٹ نہیں (Secret کے طور پر لگائیں)"}, 500);
      const subj = "Verification code: " + code, txt = "Your verification code is " + code + "\nIt is valid for 10 minutes. If you did not ask for it, ignore this email.\n\nآپ کا تصدیقی کوڈ: " + code + "\nیہ 10 منٹ تک چلے گا۔ اگر آپ نے نہیں مانگا تو اس ای میل کو نظر انداز کریں۔";
      let sent = false, why = "";
      if (env.BREVO_KEY) {                                    // main sender: Brevo (free 300/day); AgentMail is the fallback
        try {
          const r1 = await fetch("https://api.brevo.com/v3/smtp/email", {method:"POST", headers:{"api-key":env.BREVO_KEY, "Content-Type":"application/json", accept:"application/json"},
            body:JSON.stringify({sender:{name:"Health Clinic", email:env.MAIL_FROM || "salmanabbasinm@gmail.com"}, to:[{email}], subject:subj, textContent:txt})});
          if (r1.ok) sent = true; else why = "brevo " + r1.status + " " + (await r1.text()).slice(0, 120);
        } catch (e) { why = "brevo " + String(e).slice(0, 80); }
      }
      if (!sent && env.AGENTMAIL_KEY) {
        try {
          const r2 = await fetch("https://api.agentmail.to/v0/inboxes/" + encodeURIComponent(env.AGENTMAIL_INBOX || "salmanabbasinm@agentmail.to") + "/messages/send", {method:"POST", headers:{Authorization:"Bearer " + env.AGENTMAIL_KEY, "Content-Type":"application/json"}, body:JSON.stringify({to:[email], subject:subj, text:txt})});
          if (r2.ok) sent = true; else why += " | agentmail " + r2.status + " " + (await r2.text()).slice(0, 100);
        } catch (e) { why += " | agentmail " + String(e).slice(0, 80); }
      }
      if (!sent) return J({error:"mail", detail:why.slice(0, 220)}, 502);
      a1.push(now); a2.push(now); await this.st.put("rl:" + h, a1); await this.st.put("rl:" + ih, a2);
      await this.st.put("otp:" + h, {c:await sha(code + salt + h), salt, exp:now + 600000, tries:0, mode});
      return J({ok:true, left:4 - a1.length});
    }
    if (p[1] === "verify") {
      const o = await this.st.get("otp:" + h), mode = b.mode === "rec" ? "rec" : "reg";
      if (!o || now > o.exp || o.mode !== mode) return J({error:"expired"}, 410);
      if (o.tries >= 5) { await this.st.delete("otp:" + h); return J({error:"tries"}, 429); }
      o.tries++; await this.st.put("otp:" + h, o);
      if ((await sha(String(b.code || "").trim() + o.salt + h)) !== o.c) return J({error:"wrong", left:5 - o.tries}, 400);
      await this.st.delete("otp:" + h);
      if (mode === "rec") { const rec = await this.st.get("em:" + h); if (!rec) return J({error:"noreg"}, 404); try { return J({ok:true, cid:rec.cid, pw:await dec(rec.pw)}); } catch (e) { return J({error:"old"}, 500); } }
      if (!goodId(b.cid) || !goodPw(b.pw)) return J({error:"bad"}, 400);
      const old = await this.st.get("ce:" + b.cid); if (old && old !== h) await this.st.delete("em:" + old);
      const tok = rnd(16); await this.st.put("em:" + h, {cid:b.cid, pw:await enc(b.pw), tok:await sha(tok), ts:now}); await this.st.put("ce:" + b.cid, h);
      return J({ok:true, tok});
    }
    if (p[1] === "upd") {                                    // the app keeps the stored password current after a password change
      const rec = await this.st.get("em:" + h);
      if (!rec || !goodId(b.cid) || !goodPw(b.pw) || (await sha(String(b.tok || ""))) !== rec.tok) return J({error:"denied"}, 403);
      rec.cid = b.cid; rec.pw = await enc(b.pw); await this.st.put("em:" + h, rec); await this.st.put("ce:" + b.cid, h);
      return J({ok:true});
    }
    return J({error:"?"}, 404);
  }
  async items() {
    const m = await this.st.list({prefix:"in:"}), out = [];
    for (const [k, n] of m) { if (k.includes("#")) continue; const v = await this.getBig(k); if (v) out.push({dev:k.slice(3), msg:v}); }
    return out;
  }
}
