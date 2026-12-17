---
updated: 17 December 2026
version: 2026-12-01
---

## Who we are

George is a consent-first profile directory for people and businesses in Kenya. We help people publish only what they choose to share, and let them decide who may see the rest.

For the purposes of the Data Protection Act, 2019, George is the data controller for the personal data described in this notice. You can reach us through the support details published on this site.

## What we collect

- **Account data:** your mobile number, your account role, and a record of the consent you gave when you created your account (policy version and time).
- **Profile data:** the fields you choose to add to your profile, such as your name, headline, occupation, organisations, services, about text, county and area, contact options and profile photo.
- **Visibility settings:** your choices about whether each field is public, visible on approval, or hidden.
- **Access requests and blocks:** requests you send or receive, our decisions, and the list of people you block.
- **Business customer lists:** names, phone numbers, notes and consent details that a business owner records about people who agreed to be on its list. These are encrypted at rest.
- **Trust and safety records:** reports about profiles, moderation notes, and the append-only audit log of sensitive actions.
- **Security data:** signed-in sessions (created time, last active time, device description), one-time codes in hashed form only, and request metadata such as a keyed hash of your IP address.

## Why we use your data and our lawful basis

- To create and run your account, sign you in with one-time codes, and keep your sessions secure (performance of our service to you).
- To publish your profile according to the visibility settings you choose (your consent, which you can change at any time).
- To handle access requests, blocks and reports, and to keep the directory safe (our legitimate interest in a safe service, and your consent where required).
- To keep records that the law requires or that we need to demonstrate accountability, such as consent records and audit logs (legal obligation and legitimate interest).
- To send one-time codes by SMS through our SMS provider (performance of our service).

We do not sell your personal data, and we do not use it for advertising.

## Visibility: who sees what

- **Public** fields can be seen by anyone who opens your profile and can appear in search results.
- **On approval** fields are visible only to signed-in people whose access request you have approved. Everyone else sees only that protected details exist.
- **Hidden** fields are visible only to you. They are never included in public profiles, search results, or another person's view of your profile.
- If you block someone, they cannot open or find your profile, and any pending or approved access request between you is closed.
- Draft and suspended profiles are not shown publicly.

## Who we share data with

We share personal data only with service providers who process it on our instructions, and only as needed to run the service:

- an SMS provider that delivers your one-time codes;
- hosting, database and object storage providers that run the platform;
- our trust and safety staff and administrators, who review reports and can moderate profiles;
- authorities, where the law requires it.

Staff of a business you are invited to can read that business's customer list, as described in the business terms. They cannot change it.

## Cookies and local storage

We keep our browser storage to a minimum:

- a session cookie that is invisible to page scripts and is required to keep you signed in;
- a CSRF token cookie used to protect forms against cross-site request forgery;
- your colour-theme choice, saved in your browser's local storage.

We do not use advertising cookies, third-party analytics or tracking pixels.

## How long we keep data

- We keep your account and profile until you delete your account.
- When you ask us to delete your account, it is signed out everywhere and hidden from the directory immediately. After the grace period shown in your privacy settings, your account, profile, photo, contacts, access requests, blocks and customer lists are permanently deleted.
- Signing in again during the grace period cancels the deletion.
- Audit log entries about sensitive actions are retained after deletion for accountability. They do not contain phone numbers, one-time codes or cookies.
- One-time codes are short-lived and stored only as a keyed hash.

## How we protect your data

- One-time codes are six digits, randomly generated, stored hashed, expire quickly, allow only a limited number of attempts and can be used once.
- Sessions are opaque random tokens stored server-side and rotated when you sign in. You can sign out one device or every device.
- Contact options and business customer details are encrypted in the database with AES-256-GCM, with support for key rotation.
- Uploaded photos are checked by content, stripped of metadata such as location, re-encoded, stored in a private bucket and served only through short-lived signed links.
- Every sensitive action is written to an append-only audit log.

## Your rights under the Data Protection Act, 2019

Subject to the Act, you have the right to:

- be informed about how your data is used;
- access the personal data we hold about you - use "Download my data" in your privacy settings;
- correct inaccurate data - most profile details can be edited directly;
- request deletion of your data - use "Delete your account" in your privacy settings;
- object to or restrict processing, and withdraw consent at any time;
- complain to the Office of the Data Protection Commissioner (Kenya) at [odpc.go.ke](https://www.odpc.go.ke).

We do not make automated decisions that have legal or similarly significant effects on you. Reports are reviewed by people.

## Changes to this notice

We may update this notice as the service changes. The current version and last updated date are shown at the top of this page. If a change materially affects how we use your data, we will ask for your consent again where the law requires it.
