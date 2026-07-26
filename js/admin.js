// js/admin.js
import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabase-client.js";

const el = (id) => document.getElementById(id);
let currentTab = "pending";
let pendingDeclineId = null;

function fmtTime(t) {
  const [h, m] = t.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${period}`;
}

// ---------------------------------------------------------------- AUTH ----

async function handleLogin(e) {
  e.preventDefault();
  const btn = el("loginBtn");
  const msg = el("loginMsg");
  msg.style.display = "none";
  btn.disabled = true;
  btn.textContent = "Signing in…";

  const email = el("loginEmail").value.trim();
  const password = el("loginPassword").value;

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    msg.textContent = error.message;
    msg.className = "form-msg error toast-anim";
    msg.style.display = "block";
    btn.disabled = false;
    btn.textContent = "Sign in";
    return;
  }

  // Confirm this user actually has an admin_profiles row (RLS will otherwise
  // just return empty data everywhere, which is safe but confusing — check explicitly).
  const { data: profile } = await supabase
    .from("admin_profiles")
    .select("*")
    .eq("id", data.user.id)
    .maybeSingle();

  if (!profile) {
    msg.textContent = "This account isn't registered as a dispatcher. Contact the site owner.";
    msg.className = "form-msg error toast-anim";
    msg.style.display = "block";
    await supabase.auth.signOut();
    btn.disabled = false;
    btn.textContent = "Sign in";
    return;
  }

  showDashboard(data.user);
}

async function handleSignOut() {
  await supabase.auth.signOut();
  el("dashView").style.display = "none";
  el("loginView").style.display = "flex";
}

function showDashboard(user) {
  el("loginView").style.display = "none";
  el("dashView").style.display = "block";
  el("adminEmailLabel").textContent = user.email;
  loadBookings();
}

// ------------------------------------------------------------ BOOKINGS ----

async function loadBookings() {
  const list = el("bookingsList");
  list.innerHTML = `<div class="empty-state">Loading…</div>`;

  let query = supabase
    .from("bookings")
    .select("*, client:clients(full_name, phone), vehicle:vehicles(name)")
    .order("ride_date", { ascending: true })
    .order("start_time", { ascending: true });

  if (currentTab === "pending") query = query.eq("status", "pending");
  if (currentTab === "confirmed") query = query.eq("status", "confirmed");

  const { data, error } = await query;

  if (error) {
    list.innerHTML = `<div class="empty-state">Couldn't load bookings: ${error.message}</div>`;
    return;
  }

  if (!data || data.length === 0) {
    list.innerHTML = `<div class="empty-state">Nothing here yet 🐾</div>`;
    return;
  }

  list.innerHTML = "";
  data.forEach((b) => list.appendChild(renderBookingRow(b)));
}

function renderBookingRow(b) {
  const row = document.createElement("div");
  row.className = "booking-row";

  const actions =
    b.status === "pending"
      ? `<button class="btn btn-primary btn-sm" data-action="confirm">Confirm & notify</button>
         <button class="btn btn-ghost btn-sm" data-action="decline">Decline</button>`
      : b.status === "confirmed"
      ? `<button class="btn btn-ghost btn-sm" data-action="complete">Mark completed</button>
         <button class="btn btn-ghost btn-sm" data-action="cancel">Cancel</button>`
      : "";

  row.innerHTML = `
    <div>
      <span class="ref">${b.reference_code}</span>
      <h4>${b.client?.full_name || "Unknown"} · ${b.pet_names}</h4>
      <div class="meta">
        <span>📅 ${b.ride_date} · ${fmtTime(b.start_time)}–${fmtTime(b.end_time)}</span>
        <span>📍 ${b.pickup_address} → ${b.dropoff_address}</span>
        <span>📱 ${b.client?.phone || "—"}</span>
        <span class="status-tag status-${b.status}">${b.status}</span>
        ${b.whatsapp_sent ? '<span class="status-tag status-confirmed">✓ WhatsApp sent</span>' : ""}
      </div>
    </div>
    <div class="actions">${actions}</div>
  `;

  row.querySelector('[data-action="confirm"]')?.addEventListener("click", () => updateStatus(b.id, "confirmed"));
  row.querySelector('[data-action="decline"]')?.addEventListener("click", () => openDeclineModal(b.id));
  row.querySelector('[data-action="complete"]')?.addEventListener("click", () => updateStatus(b.id, "completed"));
  row.querySelector('[data-action="cancel"]')?.addEventListener("click", () => updateStatus(b.id, "cancelled"));

  return row;
}

async function updateStatus(bookingId, status, extra = {}) {
  const { error } = await supabase.from("bookings").update({ status, ...extra }).eq("id", bookingId);
  if (error) {
    alert("Couldn't update booking: " + error.message);
    return;
  }

  // Trigger WhatsApp notification for statuses that should message the client
  if (status === "confirmed" || status === "declined") {
    await notifyWhatsApp(bookingId);
  }

  loadBookings();
}

async function notifyWhatsApp(bookingId) {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData?.session?.access_token || SUPABASE_ANON_KEY;

    await fetch(`${SUPABASE_URL}/functions/v1/send-whatsapp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ bookingId }),
    });
  } catch (err) {
    console.error("WhatsApp notify failed", err);
    // Non-fatal — booking status is already saved; dispatcher can retry from the row.
  }
}

function openDeclineModal(bookingId) {
  pendingDeclineId = bookingId;
  el("declineReason").value = "";
  el("declineModal").style.display = "flex";
}

function closeDeclineModal() {
  pendingDeclineId = null;
  el("declineModal").style.display = "none";
}

async function confirmDecline() {
  if (!pendingDeclineId) return;
  const reason = el("declineReason").value.trim();
  await updateStatus(pendingDeclineId, "declined", { decline_reason: reason || null });
  closeDeclineModal();
}

// ---------------------------------------------------------------- FLEET ----

async function loadFleet() {
  const box = el("fleetInfo");
  box.innerHTML = "Loading…";

  const { data, error } = await supabase
    .from("vehicles")
    .select("*, driver:drivers(full_name, phone, whatsapp_number)");

  if (error || !data) {
    box.innerHTML = `<p>Couldn't load fleet.</p>`;
    return;
  }

  box.innerHTML = data
    .map(
      (v) => `
      <div style="margin-top:16px; padding-top:16px; border-top:1px solid #eee;">
        <div class="fleet-row"><span>Vehicle</span><strong>${v.name} (${v.plate_number})</strong></div>
        <div class="fleet-row"><span>Status</span><strong>${v.status}</strong></div>
        <div class="fleet-row"><span>Max pets</span><strong>${v.max_pets}</strong></div>
        <div class="fleet-row"><span>Driver</span><strong>${v.driver?.full_name || "Unassigned"}</strong></div>
        <div class="fleet-row"><span>Driver WhatsApp</span><strong>${v.driver?.whatsapp_number || "—"}</strong></div>
      </div>
    `
    )
    .join("");
}

// ----------------------------------------------------------------- TABS ----

function initTabs() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentTab = btn.dataset.tab;

      if (currentTab === "fleet") {
        el("bookingsTab").style.display = "none";
        el("fleetTab").style.display = "block";
        loadFleet();
      } else {
        el("bookingsTab").style.display = "block";
        el("fleetTab").style.display = "none";
        loadBookings();
      }
    });
  });
}

// ----------------------------------------------------------------- INIT ----

async function init() {
  initTabs();
  el("loginForm").addEventListener("submit", handleLogin);
  el("signOutBtn").addEventListener("click", handleSignOut);
  el("declineCancelBtn").addEventListener("click", closeDeclineModal);
  el("declineConfirmBtn").addEventListener("click", confirmDecline);

  const { data } = await supabase.auth.getSession();
  if (data?.session?.user) {
    const { data: profile } = await supabase
      .from("admin_profiles")
      .select("*")
      .eq("id", data.session.user.id)
      .maybeSingle();
    if (profile) showDashboard(data.session.user);
  }
}

init();
