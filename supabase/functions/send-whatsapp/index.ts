// supabase/functions/send-whatsapp/index.ts
//
// Sends a WhatsApp message to a client via Meta's WhatsApp Cloud API when a
// booking is confirmed (or declined) by an admin.
//
// Deploy:
//   supabase functions deploy send-whatsapp
//   supabase secrets set WHATSAPP_TOKEN=xxxx WHATSAPP_PHONE_NUMBER_ID=xxxx
//     SUPABASE_URL=xxxx SUPABASE_SERVICE_ROLE_KEY=xxxx
//
// Call it from the admin dashboard after a status update, passing the
// booking id:
//   POST /functions/v1/send-whatsapp   { "bookingId": "..." }
//
// Swap the sendViaWhatsAppCloudApi() body for Twilio's API instead if you'd
// rather use Twilio for WhatsApp — just replace that one function.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const WHATSAPP_TOKEN = Deno.env.get("WHATSAPP_TOKEN")!;
const WHATSAPP_PHONE_NUMBER_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

function buildMessage(booking: any) {
  const dateStr = new Date(booking.ride_date + "T00:00:00").toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  if (booking.status === "confirmed") {
    return (
      `🐾 *PawTaxi — Booking Confirmed!*\n\n` +
      `Reference: *${booking.reference_code}*\n` +
      `Date: ${dateStr}\n` +
      `Time: ${booking.start_time.slice(0, 5)} – ${booking.end_time.slice(0, 5)}\n` +
      `Pickup: ${booking.pickup_address}\n` +
      `Drop-off: ${booking.dropoff_address}\n` +
      `Pet(s): ${booking.pet_names}\n\n` +
      `Your driver ${booking.driver_name ?? ""} (${booking.driver_phone ?? ""}) will be right on time. ` +
      `Reply to this chat if anything changes.\n\n` +
      `Track or manage this booking anytime with your reference code on our site.`
    );
  }

  if (booking.status === "declined") {
    return (
      `🐾 *PawTaxi — Booking Update*\n\n` +
      `Reference: *${booking.reference_code}*\n` +
      `Unfortunately we can't take this ride: ${booking.decline_reason || "the requested slot is unavailable."}\n\n` +
      `Please rebook a different time on our site — sorry for the inconvenience!`
    );
  }

  return null;
}

async function sendViaWhatsAppCloudApi(toPhoneE164: string, body: string) {
  const to = toPhoneE164.replace("+", "");
  const res = await fetch(
    `https://graph.facebook.com/v20.0/${WHATSAPP_PHONE_NUMBER_ID}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${WHATSAPP_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "text",
        text: { body },
      }),
    }
  );
  const json = await res.json();
  return { ok: res.ok, json };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  try {
    const { bookingId } = await req.json();
    if (!bookingId) {
      return new Response(JSON.stringify({ error: "bookingId is required" }), { status: 400 });
    }

    const { data: booking, error } = await supabase
      .from("bookings")
      .select(
        `*, client:clients(full_name, whatsapp_number, phone), driver:drivers(full_name, phone)`
      )
      .eq("id", bookingId)
      .single();

    if (error || !booking) {
      return new Response(JSON.stringify({ error: error?.message || "Booking not found" }), {
        status: 404,
      });
    }

    const flatBooking = {
      ...booking,
      driver_name: booking.driver?.full_name,
      driver_phone: booking.driver?.phone,
    };

    const message = buildMessage(flatBooking);
    if (!message) {
      return new Response(JSON.stringify({ skipped: true, reason: "status not notifiable" }), {
        status: 200,
      });
    }

    const toNumber = booking.client?.whatsapp_number || booking.client?.phone;
    const { ok, json } = await sendViaWhatsAppCloudApi(toNumber, message);

    await supabase.from("notification_log").insert({
      booking_id: bookingId,
      channel: "whatsapp",
      status: ok ? "sent" : "failed",
      provider_response: json,
    });

    if (ok) {
      await supabase
        .from("bookings")
        .update({ whatsapp_sent: true, whatsapp_sent_at: new Date().toISOString() })
        .eq("id", bookingId);
    }

    return new Response(JSON.stringify({ ok, providerResponse: json }), {
      status: ok ? 200 : 502,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), { status: 500 });
  }
});
