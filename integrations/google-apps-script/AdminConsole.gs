// Bound-spreadsheet administration only. Never add these entry points to doGet/doPost.
function openAdminConsole() {
    licenseAdmin_();
    SpreadsheetApp.getUi().showModalDialog(
        HtmlService.createHtmlOutputFromFile("AdminConsoleView")
            .setWidth(1440)
            .setHeight(900),
        "NexoNest Management",
    );
}

function adminSnapshot(productId) {
    licenseAdmin_();
    return licenseWithProduct_(productId || "nexosolve", () => {
        const now = Date.now(),
            accounts = licenseRows_("Accounts"),
            grants = licenseRows_("Licenses"),
            vouchers = licenseRows_("Vouchers");
        const paid = {};
        grants.concat(vouchers).forEach((row) => {
            const value = row.value;
            if (
                value.product === licenseProduct_() &&
                !value.revoked &&
                value.startsAt <= now &&
                value.endsAt > (paid[value.account] || 0)
            )
                paid[value.account] = value.endsAt;
        });
        const safeAccounts = accounts.map((row) => {
            const a = row.value,
                endsAt = Math.max(a.trialEnd || 0, paid[a.id] || 0);
            return {
                email: a.email,
                name: a.displayName || "",
                status: a.disabled
                    ? "Disabled"
                    : a.deletedAt
                      ? "Needs sign-in"
                      : "Enabled",
                access:
                    endsAt <= now
                        ? "Expired"
                        : paid[a.id] >= endsAt
                          ? "License"
                          : "Account trial",
                endsAt,
                device: a.device
                    ? "Activated"
                    : a.bindAfter > now
                      ? "Transfer pending"
                      : "Not activated",
            };
        });
        const emails = {};
        accounts.forEach((row) => {
            emails[row.value.id] = row.value.email;
        });
        const safeGrant = (row, table) => ({
            id: row.key,
            table,
            email: emails[row.value.account || row.value.assignedAccount] || "",
            months: row.value.months,
            startsAt: row.value.startsAt || 0,
            endsAt: row.value.endsAt || 0,
            redeemBy: row.value.redeemBy || 0,
            courseId: row.value.courseId || "",
            campaign: row.value.campaign || "",
            state: row.value.revoked
                ? "Revoked"
                : row.value.account
                  ? row.value.endsAt > now
                      ? "Active"
                      : "Expired"
                  : row.value.redeemBy <= now
                    ? "Expired"
                    : "Available",
        });
        const courses =
            typeof workshopCourses_ === "function" ? workshopCourses_().map(course => {
              const sheet = SpreadsheetApp.openById(WORKSHOP_BOOK).getSheetByName(course.sheet);
              return Object.assign({}, course, { registrationCount: sheet ? Math.max(0, sheet.getLastRow() - 1) : 0,
                registrationEnabled: course.state === 'open' && (course.id !== 'workshop-2026-10' || PropertiesService.getScriptProperties().getProperty('WORKSHOP_ENABLED') === 'true') });
            }) : [];
        const webinars = adminWebinars_();
        const registrations = [
            ...adminNewsletterRegistrations_(),
            ...webinars.flatMap(event => adminWebinarRows_(event.id.slice(ADMIN_WEBINAR_PREFIX.length)).map(({values}) => ({
                id: String(values[0]), name: String(values[3]), email: String(values[2]),
                kind: "Webinar", eventId: event.id, eventName: event.name.replace(/^Webinar · /, ""),
                submittedAt: adminTimestamp_(values[7]), phone: String(values[14]), status: String(values[5]),
                confirmation: String(values[9]), newsletterOptIn: values[12] === true,
                revision: licenseHash_(JSON.stringify(values)),
            }))),
            ...courses.flatMap(course => adminRegistrationRows_(course).map(({values}) => ({
                id: String(values[0]), name: String(values[2]), email: String(values[3]),
                kind: "Course", eventId: course.id, eventName: course.name,
                submittedAt: adminTimestamp_(values[1]), fee: values[9], receipt: adminReceiptUrl_(values[16]),
                status: String(values[17]), note: String(values[20]), confirmation: String(values[22]),
                revision: licenseHash_(JSON.stringify(values)),
            }))),
        ].sort((a, b) => b.submittedAt - a.submittedAt);
        return {
            products: licenseProducts_(),
            productId: licenseProduct_(),
            accounts: safeAccounts,
            licenses: grants
                .filter((row) => row.value.product === licenseProduct_())
                .map((row) => ({...safeGrant(row, "Licenses"), source: "Direct grant"}))
                .concat(vouchers
                    .filter(row => row.value.product === licenseProduct_() && row.value.account)
                    .map(row => ({...safeGrant(row, "Vouchers"), source: "Voucher"})))
                .concat(accounts.filter(({value}) => value.trialEnd > 0 && (!value.trialStart || value.trialEnd > value.trialStart))
                    .map(({value}) => ({
                        id: value.id, email: value.email, startsAt: value.trialStart || 0,
                        endsAt: value.trialEnd, source: "Trial",
                        state: value.disabled ? "Disabled" : value.trialEnd > now ? "Active" : "Expired",
                    })))
                .sort((a, b) => b.startsAt - a.startsAt),
            vouchers: vouchers
                .filter((row) => row.value.product === licenseProduct_() && !row.value.account)
                .map((row) => safeGrant(row, "Vouchers")),
            courses,
            webinars,
            registrations,
            generatedAt: now,
            stats: {
                accounts: accounts.length,
                active: safeAccounts.filter(
                    (a) => a.status === "Enabled" && a.endsAt > now,
                ).length,
                vouchers: vouchers.filter(
                    (row) =>
                        row.value.product === licenseProduct_() &&
                        !row.value.revoked &&
                        !row.value.account &&
                        row.value.redeemBy > now,
                ).length,
                pending: registrations.filter(
                    (row) => row.status === "pending" || row.status === "در انتظار بررسی",
                ).length,
            },
        };
    });
}

function adminRegistrationRows_(course) {
    const sheet = SpreadsheetApp.openById(WORKSHOP_BOOK).getSheetByName(
        course.sheet,
    );
    if (!sheet || sheet.getLastRow() < 2) return [];
    workshopSheet_(course); // Validate the schema before interpreting a registration.
    return sheet
        .getRange(2, 1, sheet.getLastRow() - 1, WORKSHOP_HEADERS.length)
        .getValues()
        .map((values, i) => ({ row: i + 2, values }));
}

function adminReceiptUrl_(value) {
    const url = String(value || "");
    return /^https:\/\/drive\.google\.com\/[^\s<>"']+$/.test(url) ? url : "";
}

function adminLicenseAction(request) {
    licenseAdmin_();
    return licenseWithProduct_(request.product, () => {
        const email = licenseEmail_(request.email);
        if (request.action === "grant") {
            licenseResolveProduct_(request.product, true);
            if (!request.operationId)
                throw new Error("An activation operation ID is required.");
            grantLicense(email, request.months, request.operationId);
        } else if (request.action === "disable")
            disableLicenseAccount(email, true);
        else if (request.action === "enable")
            disableLicenseAccount(email, false);
        else if (request.action === "signout")
            resetLicenseAccount(email, false);
        else if (request.action === "release")
            return {
                message:
                    "Device transfer is available after " +
                    releaseLicenseDevice(email) +
                    ". Existing offline leases are preserved until expiry.",
            };
        else throw new Error("Unknown account action.");
        return {
            message:
                "Account updated. Existing offline access may remain valid for up to seven days. No email was sent.",
        };
    });
}

function adminRevokeGrant(request) {
    licenseAdmin_();
    return licenseWithProduct_(request.product, () => {
        if (!["Licenses", "Vouchers"].includes(request.table))
            throw new Error("Unknown grant table.");
        const grant = licenseGet_(request.table, request.id);
        if (!grant || grant.product !== licenseProduct_())
            throw new Error("Grant not found in this product.");
        revokeLicenseGrant(request.table, request.id);
        return {
            message:
                "Grant revoked. Existing offline access may remain valid until expiry.",
        };
    });
}

function adminDeletePlan_(emails) {
    if (!Array.isArray(emails) || emails.length < 1 || emails.length > 100)
        throw new Error("Select 1–100 accounts.");
    const normalized = [...new Set(emails.map(licenseEmail_))].sort();
    const accounts = licenseRows_("Accounts"),
        sessions = licenseRows_("Sessions"),
        codes = licenseRows_("LoginCodes"),
        devices = licenseRows_("Devices");
    const selected = accounts.filter((row) =>
        normalized.includes(row.value.email),
    );
    if (selected.length !== normalized.length)
        throw new Error(
            "The account list changed. Refresh and select the remaining accounts.",
        );
    const keys = new Set(selected.map((row) => row.key)),
        ids = new Set(selected.map((row) => row.value.id));
    const affected = new Set();
    selected.forEach((row) =>
        [row.value.device]
            .concat(row.value.erasureDevices || [])
            .filter(Boolean)
            .forEach((device) => affected.add(device)),
    );
    sessions
        .filter((row) => keys.has(row.value.account))
        .forEach((row) => affected.add(row.value.device));
    codes
        .filter((row) => normalized.includes(row.value.email))
        .forEach((row) => affected.add(row.value.device));
    devices
        .filter((row) => ids.has(row.value.trialAccount))
        .forEach((row) => affected.add(row.key));
    const shared = [...affected].filter(
        (device) =>
            accounts.some(
                (row) =>
                    !keys.has(row.key) &&
                    (row.value.device === device ||
                        (row.value.erasureDevices || []).includes(device)),
            ) ||
            sessions.some(
                (row) =>
                    !keys.has(row.value.account) && row.value.device === device,
            ) ||
            codes.some(
                (row) =>
                    !normalized.includes(row.value.email) &&
                    row.value.device === device,
            ),
    );
    // Revalidate all involved ledgers at commit, not just the account checkbox selection.
    const relevant = {
        Accounts: (row) =>
            keys.has(row.key) ||
            affected.has(row.value.device) ||
            (row.value.erasureDevices || []).some((device) =>
                affected.has(device),
            ),
        Sessions: (row) =>
            keys.has(row.value.account) || affected.has(row.value.device),
        LoginCodes: (row) =>
            normalized.includes(row.value.email) ||
            affected.has(row.value.device),
        Devices: (row) => affected.has(row.key),
        Licenses: (row) => ids.has(row.value.account),
        Vouchers: (row) =>
            ids.has(row.value.account) || ids.has(row.value.assignedAccount),
        Events: (row) => ids.has(row.value.account),
        Rates: (row) =>
            normalized.some(
                (email) => row.key === "email:" + licenseHash_(email),
            ) ||
            [...ids].some((id) => row.key === "voucher:" + id) ||
            [...affected].some((device) => row.key === "device:" + device),
    };
    const fingerprint = LICENSE_TABLES.map((table) => [
        table,
        licenseRows_(table)
            .filter(relevant[table])
            .map((row) => [row.key, row.value]),
    ]);
    return {
        emails: normalized,
        accounts: normalized.length,
        sharedDevices: shared.length,
        exclusiveDevices: affected.size - shared.length,
        revision: licenseHash_(
            JSON.stringify([licenseProduct_(), normalized, fingerprint]),
        ),
        phrase:
            "DELETE " +
            normalized.length +
            (normalized.length === 1 ? " ACCOUNT" : " ACCOUNTS"),
    };
}

function adminPreviewDeletion(productId, emails) {
    licenseAdmin_();
    return licenseWithProduct_(productId, () => {
        const lock = LockService.getScriptLock();
        lock.waitLock(10000);
        try {
            return adminDeletePlan_(emails);
        } finally {
            lock.releaseLock();
        }
    });
}

function adminDeleteAccounts(request) {
    licenseAdmin_();
    return licenseWithProduct_(request.product, () => {
        const lock = LockService.getScriptLock();
        lock.waitLock(10000);
        try {
            const plan = adminDeletePlan_(request.emails);
            if (
                request.revision !== plan.revision ||
                request.phrase !== plan.phrase
            )
                throw new Error(
                    "Deletion confirmation is stale or does not match. Preview again. No accounts were removed.",
                );
            plan.emails.forEach(licenseEraseAccount_);
            return {
                message:
                    plan.accounts +
                    " account(s) deleted. Shared device limits, remaining accounts, other products and workshop registrations were preserved. Existing offline access may continue until expiry.",
            };
        } finally {
            try {
                licenseRefreshAdminSafely_();
            } finally {
                lock.releaseLock();
            }
        }
    });
}

function adminIssueVouchers(request) {
    licenseAdmin_();
    return licenseWithProduct_(request.product, () => {
        licenseResolveProduct_(request.product, true);
        if (!/^[a-zA-Z0-9_-]{20,100}$/.test(String(request.operationId || "")))
            throw new Error("A voucher operation ID is required.");
        if (
            ![3, 6, 12].includes(request.months) ||
            !Number.isInteger(request.count) ||
            request.count < 1 ||
            request.count > 100
        )
            throw new Error("Select 3/6/12 months and 1–100 codes.");
        const email = request.email ? licenseEmail_(request.email) : "";
        if (email && request.count !== 1)
            throw new Error("An account-bound batch contains one code.");
        const redeemBy = Date.parse(request.redeemBy);
        if (!Number.isFinite(redeemBy))
            throw new Error("Enter a redemption deadline.");
        const courseId = request.courseId
            ? workshopResolveCourse_(request.courseId).id
            : "";
        const campaign = String(request.campaign || "").trim();
        if (campaign.length > 120) throw new Error("Campaign is too long.");
        const lock = LockService.getScriptLock();
        lock.waitLock(10000);
        try {
            const account = email
                ? licenseGet_("Accounts", licenseHash_(email))
                : null;
            if (email && (!account || account.disabled || account.deletedAt))
                throw new Error("Select an enabled verified account.");
            const key = licenseHash_(
                licenseProduct_() + ":" + request.operationId,
            );
            const secret = PropertiesService.getScriptProperties().getProperty(
                licenseProperty_("TOKEN_SECRET"),
            );
            if (!secret)
                throw new Error("Product token secret is not configured.");
            const plan = {
                tokenVersion: licenseHash_(secret),
                product: licenseProduct_(),
                account: account ? account.id : "",
                months: request.months,
                count: request.count,
                redeemBy,
                courseId,
                campaign,
            };
            const fingerprint = licenseHash_(JSON.stringify(plan)),
                previous = adminDataRows_("Batches").find(
                    (row) => row.key === key,
                );
            if (previous && previous.value.fingerprint !== fingerprint)
                throw new Error(
                    "The operation ID belongs to a different voucher batch.",
                );
            if (!previous) {
                if (
                    redeemBy <= Date.now() ||
                    redeemBy > licenseAddMonths_(Date.now(), 24)
                )
                    throw new Error("Use a future deadline within two years.");
                adminDataPut_(
                    "Batches",
                    key,
                    Object.assign({}, plan, {
                        fingerprint,
                        createdAt: Date.now(),
                    }),
                );
            }
            const codes = [];
            for (let i = 0; i < request.count; i++) {
                const proof = Utilities.base64EncodeWebSafe(
                    Utilities.computeHmacSha256Signature(
                        "admin-voucher:" +
                            licenseProduct_() +
                            ":" +
                            request.operationId +
                            ":" +
                            i,
                        secret,
                    ),
                );
                const code =
                        "NX-" + licenseHash_(proof).slice(0, 32).toUpperCase(),
                    voucherKey = licenseHash_(code);
                if (!licenseGet_("Vouchers", voucherKey))
                    licensePut_("Vouchers", voucherKey, {
                        product: plan.product,
                        months: plan.months,
                        redeemBy,
                        assignedAccount: plan.account,
                        account: "",
                        revoked: false,
                        courseId,
                        campaign,
                        batch: key,
                    });
                codes.push(code);
            }
            return {
                codes,
                message:
                    "Copy these codes securely. No email was sent. Retrying this exact operation recovers the same batch.",
            };
        } finally {
            try {
                licenseRefreshAdminSafely_();
            } finally {
                lock.releaseLock();
            }
        }
    });
}

function adminReviewRegistration(request) {
    licenseAdmin_();
    if (!["approve", "reject"].includes(request.decision))
        throw new Error("Select a review decision.");
    const note = workshopText_(request.note, 500),
        course = workshopResolveCourse_(request.courseId);
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
        const item = adminRegistrationRows_(course).find(
            (row) => String(row.values[0]) === request.id,
        );
        if (
            !item ||
            item.values[17] !== "در انتظار بررسی" ||
            licenseHash_(JSON.stringify(item.values)) !== request.revision
        )
            throw new Error(
                "This registration changed or was already reviewed. Refresh before continuing.",
            );
        workshopSheet_(course)
            .getRange(item.row, 18, 1, 4)
            .setValues([
                [
                    request.decision === "approve" ? "تأیید شده" : "رد شده",
                    LICENSE_OWNER,
                    new Date().toISOString(),
                    workshopSafe_(note),
                ],
            ]);
        return {
            message:
                "Review decision saved. No confirmation email, certificate or license was issued.",
        };
    } finally {
        lock.releaseLock();
    }
}

const ADMIN_WEBINAR_PREFIX = "webinar:";

function adminWebinars_() {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("WebinarEvents");
    if (!sheet || sheet.getLastRow() < 2) return [];
    return sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getDisplayValues()
        .filter(([id]) => /^[a-z0-9-]{1,80}$/.test(id))
        .map(([id, titleFa, titleEn]) => ({
            id: ADMIN_WEBINAR_PREFIX + id, name: "Webinar · " + (titleEn || titleFa || id)
        }));
}

function adminWebinarRows_(eventId) {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("WebinarRegistrations");
    if (!sheet || sheet.getLastRow() < 2) return [];
    return webinarTable_().getRange(2, 1, sheet.getLastRow() - 1, WEBINAR_HEADERS.length)
        .getValues().map((values, i) => ({row: i + 2, values}))
        .filter(({values}) => values[1] === eventId);
}

function adminManageWebinarRegistration(request) {
    licenseAdmin_();
    const {eventId, action, id, revision, status} = request;
    if (!["add", "edit", "status", "delete"].includes(action) ||
        (action !== "delete" && !["pending", "confirmed"].includes(status)))
        throw new Error("Select a valid registration action and status.");
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
        if (!adminWebinars_().some(event => event.id === ADMIN_WEBINAR_PREFIX + eventId))
            throw new Error("The selected webinar no longer exists.");
        if (!webinarEvent_(eventId)) throw new Error("The selected webinar no longer exists.");
        const rows = adminWebinarRows_(eventId);
        let contact;
        if (action === "add" || action === "edit") {
            const name = String(request.fullName || "").trim();
            const phone = String(request.phone || "").trim();
            const address = String(request.email || "").trim();
            if (!webinarValidContact_(name, address, phone))
                throw new Error("Enter a Persian full name, a valid email and a phone number with 7 to 15 digits.");
            const email = email_(address);
            if (rows.some(({values}) => String(values[0]) !== id && String(values[2]).toLowerCase() === email))
                throw new Error("This email is already registered for this webinar.");
            contact = {name, email, phone};
        }
        if (action === "add") {
            const {name, email, phone} = contact;
            const sheet = webinarTable_();
            const row = sheet.getLastRow() + 1;
            const now = new Date();
            sheet.getRange(row, 15).setNumberFormat("@");
            sheet.getRange(row, 1, 1, WEBINAR_HEADERS.length).setValues([[
                "web_" + Utilities.getUuid(), eventId, sheetText_(email), sheetText_(name), "",
                status, "", now, status === "confirmed" ? now : "", "", "", "", false, "", sheetText_(phone), ""
            ]]);
        } else {
            const item = rows.find(({values}) => String(values[0]) === id);
            if (!item || licenseHash_(JSON.stringify(item.values)) !== revision)
                throw new Error("This registration changed. Refresh before continuing.");
            const sheet = webinarTable_();
            if (action === "delete") {
                if (String(request.confirmEmail || "").trim().toLowerCase() !== String(item.values[2]).toLowerCase())
                    throw new Error("Type the participant email to confirm permanent deletion.");
                sheet.deleteRow(item.row);
            } else if (action === "edit") {
                const {name, email, phone} = contact;
                const values = item.values.slice();
                const addressChanged = email !== String(values[2]).toLowerCase();
                values[2] = sheetText_(email);
                values[3] = sheetText_(name);
                values[14] = sheetText_(phone);
                if (addressChanged || status !== values[5]) {
                    values[5] = addressChanged ? "pending" : status;
                    values[6] = "";
                    values[8] = values[5] === "confirmed" ? new Date() : "";
                    if (addressChanged) values[9] = "";
                }
                sheet.getRange(item.row, 15).setNumberFormat("@");
                sheet.getRange(item.row, 1, 1, WEBINAR_HEADERS.length).setValues([values]);
            } else if (status !== item.values[5]) {
                // Clear the existing challenge so a previous link cannot reverse the decision.
                sheet.getRange(item.row, 6, 1, 4).setValues([[
                    status, "", item.values[7], status === "confirmed" ? new Date() : ""
                ]]);
            }
        }
        SpreadsheetApp.flush();
        return {message: "Webinar registration updated. No email was sent."};
    } finally {
        lock.releaseLock();
    }
}

function webinarValidContact_(name, address, phone) {
    return !(address.length > 254 || address.indexOf('@') > 64 || !/^[A-Za-z0-9!#$%&'*+=?^_~\/\x60\x7b\x7c\x7d\-]+(?:\.[A-Za-z0-9!#$%&'*+=?^_~\/\x60\x7b\x7c\x7d\-]+)*@[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?)*\.(?:[A-Za-z]{2,63}|xn--[A-Za-z0-9](?:[A-Za-z0-9\-]{0,57}[A-Za-z0-9])?)$/.test(address) ||
        name.length > 120 || !/^(?:(?=\p{Script_Extensions=Arabic})\p{L})(?:(?=\p{Script_Extensions=Arabic})[\p{L}\p{M}]|[ ‌‍])*$/u.test(name) ||
        !/^(?:[0-9]{7,15}|\+[1-9][0-9]{6,14})$/.test(phone));
}

function adminNewsletterRegistrations_() {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const read = (name, columns) => {
        const sheet = book.getSheetByName(name);
        const count = sheet ? sheet.getLastRow() - 1 : 0;
        return count > 0 ? sheet.getRange(2, 1, count, columns).getValues() : [];
    };
    const names = new Map(read(USERS, 4).map(row => [String(row[0]), String(row[3])]));
    return read(NEWSLETTER, 6).filter(row => row[0] && row[2]).map(row => ({
        id: String(row[0]), name: names.get(String(row[1])) || "", email: String(row[2]),
        kind: "Newsletter", eventId: "", eventName: "", submittedAt: adminTimestamp_(row[4]),
        status: String(row[5]),
    }));
}

function adminTimestamp_(value) {
    return value ? new Date(value).getTime() || 0 : 0;
}
