#!/usr/bin/env node
// Sample data for the professional-care side of the app:
//   - one admin account (can open /admin)
//   - three verified therapists (appear in matching and on /care)
//   - one member with a support-circle helper, a paid session, a pending booking,
//     a short chat and a few resources (so /help, /support, /care, /pro and /admin are not empty)
//
// Run with:  npm run seed:sample        (reads NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SECRET_KEY from .env.local)
// Safe to re-run: demo accounts are reused and their sample rows are rebuilt.
//
// Note: the professionals table is protected by a trigger, so therapists are inserted as
// "pending" and then verified through review_professional() signed in as the demo admin,
// exactly the way a real admin verifies them.

import { existsSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const PASSWORD = process.env.SEED_PASSWORD || "Recovery2026!";
const DOMAIN = "sobrietytracker.ug";

function loadEnv(file = ".env.local") {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[match[1]]) process.env[match[1]] = value;
  }
}

class SeedError extends Error {}

function fail(message) {
  throw new SeedError(message);
}

const ADMIN = { email: `admin@${DOMAIN}`, name: "Amina Nakato" };

const THERAPISTS = [
  {
    email: `sarah.nakamya@${DOMAIN}`,
    full_name: "Dr Sarah Nakamya",
    profession: "psychiatrist",
    licence_body: "Uganda Medical and Dental Practitioners Council",
    licence_number: "UMDPC/PSY/0481",
    institution: "Butabika National Referral Mental Hospital",
    bio:
      "Consultant psychiatrist at Butabika National Referral Hospital with twelve years in addiction medicine. I help people through withdrawal, medication reviews and the first months of recovery, and I work with families when that helps. Sessions are calm and unhurried, and we agree on a plan you can actually follow.",
    specialties: ["alcohol", "withdrawal_medical", "dual_diagnosis"],
    languages: ["English", "Luganda"],
    session_modes: ["video", "audio"],
    fee_ugx: 60000,
    payout_phone: "256772123456",
  },
  {
    email: `moses.okello@${DOMAIN}`,
    full_name: "Moses Okello",
    profession: "counsellor",
    licence_body: "Uganda Counselling Association",
    licence_number: "UCA/CN/2290",
    institution: "Uganda Youth Development Link (UYDEL)",
    bio:
      "I have spent nine years counselling young people in Kampala who use alcohol, cannabis and mairungi. Sessions are practical and confidential: we look at what sets off a craving, build a plan for the week ahead, and bring in family only if you want that. Evening slots are available.",
    specialties: ["alcohol", "drugs", "youth", "relapse_prevention"],
    languages: ["English", "Luo", "Swahili"],
    session_modes: ["chat", "audio"],
    fee_ugx: 35000,
    payout_phone: "256701987654",
  },
  {
    email: `grace.atim@${DOMAIN}`,
    full_name: "Grace Atim",
    profession: "clinical_psychologist",
    licence_body: "Uganda Allied Health Professionals Council",
    licence_number: "AHPC/CP/1174",
    institution: "Mental Health Uganda",
    bio:
      "Clinical psychologist working with the trauma, grief and family conflict that often sit underneath addiction. I offer a steady, structured space to talk and use cognitive behavioural approaches you can keep practising between sessions. I see women, couples and young adults.",
    specialties: ["trauma", "family", "women", "dual_diagnosis"],
    languages: ["English", "Ateso", "Luganda"],
    session_modes: ["chat", "video"],
    fee_ugx: 45000,
    payout_phone: "256782334455",
  },
];

const MEMBER = { email: `brian@${DOMAIN}`, name: "Brian Ssentongo" };

const RESOURCES = [
  {
    title: "Alcohol fact sheet",
    description: "Key facts on alcohol use, harm and treatment, from the World Health Organization.",
    institution: "World Health Organization",
    category: "factsheet",
    source_url: "https://www.who.int/news-room/fact-sheets/detail/alcohol",
  },
  {
    title: "Find an Alcoholics Anonymous meeting",
    description: "Free meetings in Kampala and online, for the person drinking and for family members.",
    institution: "Alcoholics Anonymous",
    category: "treatment",
    source_url: "https://www.aa.org/find-aa",
  },
  {
    title: "Mental health services in Uganda",
    description: "Where regional referral hospitals offer mental health and substance use care.",
    institution: "Ministry of Health Uganda",
    category: "treatment",
    source_url: "https://www.health.go.ug/",
  },
];

async function findUserId(service, email) {
  for (let page = 1; ; page += 1) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 200 });
    if (error) fail(`Could not list users: ${error.message}`);
    const found = data.users.find((u) => u.email?.toLowerCase() === email);
    if (found) return found.id;
    if (data.users.length < 200) return null;
  }
}

async function ensureUser(service, { email, name }) {
  const existing = await findUserId(service, email);
  if (existing) {
    const { error } = await service.auth.admin.updateUserById(existing, {
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: name },
    });
    if (error) fail(`Could not reset ${email}: ${error.message}`);
    return { id: existing, created: false };
  }
  const { data, error } = await service.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: name },
  });
  if (error || !data.user) fail(`Could not create ${email}: ${error?.message ?? "unknown error"}`);
  return { id: data.user.id, created: true };
}

async function signIn(url, key, email) {
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) fail(`Could not sign in as ${email}: ${error.message}`);
  return client;
}

function must(result, what) {
  if (result.error) fail(`${what}: ${result.error.message}`);
  return result.data;
}

async function main() {
  loadEnv();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !secret) fail("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set in .env.local");
  if (!publishable) fail("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be set in .env.local");

  const service = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

  const { error: schemaError } = await service.from("admins").select("user_id").limit(1);
  if (schemaError?.code === "PGRST205") {
    fail(
      "The professional-care tables are missing from this Supabase project.\n" +
        "  Open the SQL editor and run supabase/migrations/20261109000005_professional_care.sql, then re-run npm run seed:sample.",
    );
  }

  const admin = await ensureUser(service, ADMIN);
  const pros = [];
  for (const pro of THERAPISTS) pros.push({ ...pro, ...(await ensureUser(service, pro)) });
  const member = await ensureUser(service, MEMBER);
  const proIds = pros.map((p) => p.id);
  const demoIds = [admin.id, member.id, ...proIds];

  // ---- profiles (created by the sign-up trigger; give them friendly names) ----
  must(
    await service
      .from("profiles")
      .upsert(
        [
          { id: admin.id, display_name: ADMIN.name, country: "UG", timezone: "Africa/Kampala", currency: "UGX" },
          { id: member.id, display_name: MEMBER.name, country: "UG", timezone: "Africa/Kampala", currency: "UGX" },
          ...pros.map((p) => ({
            id: p.id,
            display_name: p.full_name,
            country: "UG",
            timezone: "Africa/Kampala",
            currency: "UGX",
          })),
        ],
        { onConflict: "id" },
      ),
    "Could not update profiles",
  );

  // ---- admin flag ----
  must(await service.from("admins").upsert({ user_id: admin.id }, { onConflict: "user_id" }), "Could not make the demo admin");

  // ---- rebuild the demo rows so re-runs stay clean ----
  must(await service.from("consultations").delete().eq("patient_id", member.id), "Could not clear demo bookings");
  must(await service.from("support_connections").delete().eq("member_id", member.id), "Could not clear the demo support circle");
  must(await service.from("resources").delete().in("uploaded_by", demoIds), "Could not clear demo resources");
  must(await service.from("addictions").delete().eq("user_id", member.id), "Could not clear the demo tracker");
  must(await service.from("professionals").delete().in("user_id", proIds), "Could not clear demo professional profiles");

  // ---- therapists: inserted pending, then verified by the demo admin ----
  const proRows = pros.map((p) => ({
    user_id: p.id,
    full_name: p.full_name,
    email: p.email,
    profession: p.profession,
    licence_body: p.licence_body,
    licence_number: p.licence_number,
    institution: p.institution,
    bio: p.bio,
    specialties: p.specialties,
    languages: p.languages,
    session_modes: p.session_modes,
    fee_ugx: p.fee_ugx,
    payout_phone: p.payout_phone,
    accepting_patients: true,
  }));
  must(await service.from("professionals").insert(proRows), "Could not create demo professional profiles");

  const adminClient = await signIn(url, publishable, ADMIN.email);
  for (const pro of pros) {
    must(
      await adminClient.rpc("review_professional", {
        pro: pro.id,
        decision: "verified",
        note: "Sample data added by scripts/seed-sample-data.mjs.",
      }),
      `Could not verify ${pro.full_name}`,
    );
  }

  // ---- resources: three published (as admin) and one waiting for review (as the therapist) ----
  for (const r of RESOURCES) {
    must(
      await adminClient.from("resources").insert({ ...r, uploaded_by: admin.id, status: "published" }),
      `Could not add resource "${r.title}"`,
    );
  }
  must(
    await service.from("resources").insert({
      title: "Weekly relapse-prevention plan",
      description: "A one-page plan a counsellor can fill in with you: triggers, warning signs, people to call.",
      institution: "Uganda Youth Development Link (UYDEL)",
      category: "guide",
      source_url: "https://www.uydel.org",
      uploaded_by: pros[1].id,
      status: "pending",
    }),
    "Could not add the pending resource",
  );

  // ---- the member's tracker, so "shared progress" has something to show ----
  const addiction = must(
    await service
      .from("addictions")
      .insert({
        user_id: member.id,
        type: "alcohol",
        label: "Alcohol",
        start_date: new Date(Date.now() - 45 * 86400000).toISOString(),
        reason: "To be present for my daughter.",
        daily_cost: 8000,
      })
      .select("id")
      .single(),
    "Could not add the demo tracker",
  );

  // ---- support circle: Moses is Brian's preferred helper, so /help shows "Reach your helper" ----
  const connection = must(
    await service
      .from("support_connections")
      .insert({
        member_id: member.id,
        member_name: MEMBER.name,
        helper_id: pros[1].id,
        helper_name: pros[1].full_name,
        helper_email: pros[1].email,
        relationship: "counselor",
        phone: pros[1].payout_phone,
        is_preferred: true,
        share_progress: true,
        status: "active",
        accepted_at: new Date(Date.now() - 20 * 86400000).toISOString(),
      })
      .select("id")
      .single(),
    "Could not create the demo support connection",
  );

  must(
    await service.from("support_messages").insert([
      {
        connection_id: connection.id,
        sender_id: member.id,
        body: "The evenings are the hardest. I made it through last night without drinking.",
      },
      {
        connection_id: connection.id,
        sender_id: pros[1].id,
        body: "That is a real win, Brian. Let's plan tomorrow evening: call me at 7 before the shops open, and we'll take a walk instead.",
      },
    ]),
    "Could not add demo messages",
  );

  // ---- bookings: one paid session with Moses (its room is the connection above), one awaiting payment ----
  must(
    await service.from("consultations").insert([
      {
        patient_id: member.id,
        patient_name: MEMBER.name,
        professional_id: pros[1].id,
        professional_name: pros[1].full_name,
        fee_ugx: pros[1].fee_ugx,
        platform_fee_ugx: Math.round(pros[1].fee_ugx * 0.1),
        status: "paid",
        payment_provider: "manual",
        provider_transaction_id: "DEMO-MOMO-1001",
        paid_at: new Date(Date.now() - 5 * 86400000).toISOString(),
        connection_id: connection.id,
        intake_summary:
          "Brian, 34, drinking heavily in the evenings for six years. Sober 45 days. Wants help with evening cravings and sleep.",
      },
      {
        patient_id: member.id,
        patient_name: MEMBER.name,
        professional_id: pros[2].id,
        professional_name: pros[2].full_name,
        fee_ugx: pros[2].fee_ugx,
        platform_fee_ugx: Math.round(pros[2].fee_ugx * 0.1),
        status: "awaiting_payment",
      },
    ]),
    "Could not add demo bookings",
  );

  // ---- check what the pages will read ----
  // list_professionals() hides the caller's own profile, so read it as the admin.
  const publicPros = must(await adminClient.rpc("list_professionals"), "Could not list professionals");
  const paid = must(
    await service.from("consultations").select("status").eq("patient_id", member.id),
    "Could not read demo bookings",
  );
  const helper = must(
    await service.from("support_connections").select("status, relationship").eq("member_id", member.id).single(),
    "Could not read the demo connection",
  );

  const verified = publicPros.filter((p) => proIds.includes(p.user_id));
  if (verified.length !== pros.length) fail(`Expected ${pros.length} verified therapists, found ${verified.length}`);

  console.log("\nSample data ready.\n");
  console.log(`  Admin      ${ADMIN.email.padEnd(30)} ${ADMIN.name}  → /admin`);
  for (const p of pros) console.log(`  Therapist  ${p.email.padEnd(30)} ${p.full_name} (${p.fee_ugx.toLocaleString("en-US")} UGX)`);
  console.log(`  Member     ${MEMBER.email.padEnd(30)} ${MEMBER.name}  → /care, /help, /support`);
  console.log(`\n  Password for all four: ${PASSWORD}`);
  console.log(
    `\n  ${verified.length} therapists visible in matching · ${paid.length} bookings (paid + awaiting payment) · ` +
      `preferred helper "${helper.relationship}" is ${helper.status} · ${RESOURCES.length + 1} resources\n`,
  );
  console.log("  Brian's tracker is 45 days sober on alcohol, so shared progress shows on the support page.\n");
  console.log(`  Tracker id: ${addiction.id}\n`);
}

main().catch((error) => {
  console.error(`\n✗ ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
