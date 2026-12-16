import { NextResponse } from "next/server";
import { Resend } from "resend";
import { getDbPool } from "@/lib/db";

const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

export async function POST(request) {
  try {
    const body = await request.json();
    const discordTag = String(body.discord_tag || "").trim();
    const mode = String(body.mode || "").trim();
    const currentRank = String(body.current_rank || "").trim();
    const targetRank = String(body.target_rank || "").trim();
    const gcReward = Boolean(body.gc_reward);
    const totalPrice = Number(body.total_price);

    if (!discordTag || !mode || !currentRank || !targetRank) {
      return NextResponse.json(
        { error: "Bitte alle Pflichtfelder ausfüllen." },
        { status: 400 }
      );
    }

    if (!Number.isFinite(totalPrice) || totalPrice <= 0) {
      return NextResponse.json(
        { error: "Ungültiger Gesamtpreis." },
        { status: 400 }
      );
    }

    const pool = getDbPool();

    const insertResult = await pool.query(
      `INSERT INTO orders (
        discord_tag,
        mode,
        current_rank,
        target_rank,
        gc_reward,
        total_price,
        payment_status,
        order_status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *`,
      [
        discordTag,
        mode,
        currentRank,
        targetRank,
        gcReward,
        totalPrice.toFixed(2),
        "pending_verification",
        "Offen",
      ]
    );

    const createdOrder = insertResult.rows[0];

    let recipientEmail = process.env.NOTIFY_EMAIL || "";
    try {
      const settingsRes = await pool.query(
        "SELECT notify_email FROM settings WHERE id = 1 LIMIT 1"
      );
      if (settingsRes.rows[0]?.notify_email) {
        recipientEmail = settingsRes.rows[0].notify_email;
      }
    } catch {
      // Fallback auf process.env.NOTIFY_EMAIL
    }

    if (resend && recipientEmail && recipientEmail !== "admin@nightboost.local") {
      try {
        await resend.emails.send({
          from: "NIGHT BOOST <onboarding@resend.dev>",
          to: recipientEmail,
          subject: `Neue NIGHT BOOST Bestellung #${createdOrder.id} (${mode})`,
          html: `
            <h2>Neue Bestellung bei NIGHT BOOST</h2>
            <p><strong>Bestell-ID:</strong> #${createdOrder.id}</p>
            <p><strong>Discord:</strong> ${discordTag}</p>
            <p><strong>Modus:</strong> ${mode}</p>
            <p><strong>Ränge:</strong> ${currentRank} → ${targetRank}</p>
            <p><strong>GC Reward:</strong> ${gcReward ? "Ja" : "Nein"}</p>
            <p><strong>Preis:</strong> ${Number(totalPrice).toFixed(2)} €</p>
            <p><strong>Zahlungsstatus:</strong> ${createdOrder.payment_status}</p>
          `,
        });
      } catch (mailError) {
        console.error("Resend-Mail fehlgeschlagen:", mailError);
      }
    }

    return NextResponse.json({ order: createdOrder }, { status: 201 });
  } catch (err) {
    console.error("Fehler beim Erstellen der Bestellung:", err);
    return NextResponse.json(
      { error: "Bestellung konnte nicht gespeichert werden." },
      { status: 500 }
    );
  }
}
