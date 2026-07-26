// js/booking.js — booking widget logic for index.html

import { supabase } from "./supabase-client.js";

const state = {
  vehicle: null,
  selectedDate: null,
  selectedSlot: null, // { slot_start, slot_end }
};

const el = (id) => document.getElementById(id);

function fmtTime(t) {
  // "14:00:00" -> "2:00 PM"
  const [h, m] = t.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${period}`;
}

function todayISO() {
  const d = new Date();
  return d.toISOString().slice(0, 10);
}

function maxDateISO() {
  const d = new Date();
  d.setDate(d.getDate() + 30); // allow booking up to 30 days out
  return d.toISOString().slice(0, 10);
}

async function loadVehicle() {
  const { data, error } = await supabase
    .from("vehicles")
    .select("*, driver:drivers(full_name, whatsapp_number)")
    .eq("status", "active")
    .limit(1)
    .single();

  if (error) {
    console.error(error);
    showMsg("Couldn't load vehicle availability. Please refresh.", "error");
    return;
  }
  state.vehicle = data;

  const maxPetsNote = el("maxPetsNote");
  if (maxPetsNote) {
    maxPetsNote.textContent = `${data.name} · up to ${data.max_pets} pets · ${
      data.has_carrier ? "carrier included" : "bring your own carrier"
    } · ${data.has_ac ? "air-conditioned" : ""}`;
  }
}

async function loadSlots(dateStr) {
  const slotGrid = el("slotGrid");
  slotGrid.innerHTML = `<div class="slot-empty">Loading slots…</div>`;
  state.selectedSlot = null;

  if (!state.vehicle) await loadVehicle();
  if (!state.vehicle) return;

  const { data, error } = await supabase.rpc("get_open_slots", {
    p_vehicle_id: state.vehicle.id,
    p_date: dateStr,
  });

  if (error) {
    console.error(error);
    slotGrid.innerHTML = `<div class="slot-empty">Couldn't load slots for this date.</div>`;
    return;
  }

  if (!data || data.length === 0) {
    slotGrid.innerHTML = `<div class="slot-empty">No open slots this day — try another date.</div>`;
    return;
  }

  slotGrid.innerHTML = "";
  data.forEach((slot) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "slot-btn";
    btn.textContent = fmtTime(slot.slot_start);
    btn.addEventListener("click", () => {
      document.querySelectorAll(".slot-btn.selected").forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");
      state.selectedSlot = slot;
    });
    slotGrid.appendChild(btn);
  });
}

function showMsg(text, kind) {
  const box = el("formMsg");
  if (!box) return;
  box.textContent = text;
  box.className = `form-msg ${kind} toast-anim`;
  box.style.display = "block";
}

function clearMsg() {
  const box = el("formMsg");
  if (box) box.style.display = "none";
}

async function submitBooking(e) {
  e.preventDefault();
  clearMsg();

  const submitBtn = el("bookSubmitBtn");
  const dateStr = el("rideDate").value;
  const name = el("clientName").value.trim();
  const phoneRaw = el("clientPhone").value.trim();
  const pickup = el("pickupAddress").value.trim();
  const dropoff = el("dropoffAddress").value.trim();
  const petNames = el("petNames").value.trim();
  const petCount = parseInt(el("petCount").value, 10) || 1;
  const petSize = el("petSize").value;
  const notes = el("specialInstructions").value.trim();

  if (!dateStr) return showMsg("Please choose a date.", "error");
  if (!state.selectedSlot) return showMsg("Please choose a time slot.", "error");
  if (!name || !phoneRaw) return showMsg("Please enter your name and phone number.", "error");
  if (!pickup || !dropoff) return showMsg("Please enter pickup and drop-off addresses.", "error");
  if (!petNames) return showMsg("Please tell us your pet's name.", "error");

  const phone = normalizePhone(phoneRaw);
  if (!phone) return showMsg("Please enter a valid phone number, e.g. +94771234567.", "error");

  submitBtn.disabled = true;
  submitBtn.textContent = "Booking…";

  try {
    // 1. Upsert client by phone
    const { data: client, error: clientErr } = await supabase
      .from("clients")
      .upsert({ full_name: name, phone, whatsapp_number: phone }, { onConflict: "phone" })
      .select()
      .single();

    if (clientErr) throw clientErr;

    // 2. Insert booking
    const { data: booking, error: bookingErr } = await supabase
      .from("bookings")
      .insert({
        vehicle_id: state.vehicle.id,
        driver_id: state.vehicle.driver_id,
        client_id: client.id,
        pickup_address: pickup,
        dropoff_address: dropoff,
        ride_date: dateStr,
        start_time: state.selectedSlot.slot_start,
        end_time: state.selectedSlot.slot_end,
        pet_names: petNames,
        pet_count: petCount,
        pet_size: petSize,
        special_instructions: notes || null,
      })
      .select()
      .single();

    if (bookingErr) throw bookingErr;

    showConfirmation(booking);
  } catch (err) {
    console.error(err);
    showMsg(err.message || "Something went wrong. Please try a different slot.", "error");
    submitBtn.disabled = false;
    submitBtn.textContent = "Confirm booking request";
  }
}

function normalizePhone(raw) {
  const cleaned = raw.replace(/[\s-()]/g, "");
  if (/^\+\d{9,15}$/.test(cleaned)) return cleaned;
  if (/^0\d{9}$/.test(cleaned)) return "+94" + cleaned.slice(1); // LK local -> +94, adjust as needed
  return null;
}

function showConfirmation(booking) {
  const form = el("bookingForm");
  const confirmBox = el("bookingConfirmed");
  form.style.display = "none";
  confirmBox.style.display = "block";
  confirmBox.innerHTML = `
    <div class="status-tag status-pending" style="margin-bottom:14px;">Request received</div>
    <h3>You're on the list, paws crossed! 🐾</h3>
    <p style="color:var(--espresso); opacity:.8;">
      Your reference code is <strong style="font-family:var(--font-mono); color:var(--coffee);">${booking.reference_code}</strong>.
      We'll confirm your ride and send the details to your WhatsApp shortly.
    </p>
    <div class="status-result">
      <div class="row"><span class="k">Date</span><span class="v">${booking.ride_date}</span></div>
      <div class="row"><span class="k">Time</span><span class="v">${fmtTime(booking.start_time)} – ${fmtTime(booking.end_time)}</span></div>
      <div class="row"><span class="k">Pickup</span><span class="v">${booking.pickup_address}</span></div>
      <div class="row"><span class="k">Drop-off</span><span class="v">${booking.dropoff_address}</span></div>
    </div>
    <a class="btn btn-ghost btn-sm" style="margin-top:18px;" href="status.html?ref=${booking.reference_code}">Track this booking</a>
  `;
}

export async function initBookingWidget() {
  const dateInput = el("rideDate");
  if (!dateInput) return;

  dateInput.min = todayISO();
  dateInput.max = maxDateISO();
  dateInput.value = todayISO();

  await loadVehicle();
  await loadSlots(dateInput.value);

  dateInput.addEventListener("change", () => loadSlots(dateInput.value));
  el("bookingForm").addEventListener("submit", submitBooking);
}
