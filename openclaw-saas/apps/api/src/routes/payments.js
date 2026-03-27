import { sql } from '../db/index.js';

const ALLOWED_AMOUNTS = [1, 5, 10, 25];

const PAYPAL_CLIENT_ID = process.env.PAYPAL_CLIENT_ID;
const PAYPAL_CLIENT_SECRET = process.env.PAYPAL_CLIENT_SECRET;
const PAYPAL_MODE = process.env.PAYPAL_MODE || 'sandbox';

const PAYPAL_BASE_URL = PAYPAL_MODE === 'live'
    ? 'https://api-m.paypal.com'
    : 'https://api-m.sandbox.paypal.com';

async function getPayPalAccessToken() {
    const auth = Buffer.from(`${PAYPAL_CLIENT_ID}:${PAYPAL_CLIENT_SECRET}`).toString('base64');
    const res = await fetch(`${PAYPAL_BASE_URL}/v1/oauth2/token`, {
        method: 'POST',
        headers: {
            'Authorization': `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
    });

    if (!res.ok) {
        const err = await res.text();
        throw new Error(`PayPal auth failed: ${err}`);
    }

    const data = await res.json();
    return data.access_token;
}

export async function paymentRoutes(app) {

    // Create PayPal order
    app.post('/api/payments/create-order', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }

        if (!PAYPAL_CLIENT_ID || !PAYPAL_CLIENT_SECRET) {
            return reply.status(503).send({ error: 'Payment service not configured' });
        }

        const { amount } = request.body || {};

        if (!ALLOWED_AMOUNTS.includes(amount)) {
            return reply.status(400).send({
                error: `Invalid amount. Allowed: ${ALLOWED_AMOUNTS.join(', ')}`,
            });
        }

        const accessToken = await getPayPalAccessToken();

        const res = await fetch(`${PAYPAL_BASE_URL}/v2/checkout/orders`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                intent: 'CAPTURE',
                purchase_units: [{
                    amount: {
                        currency_code: 'USD',
                        value: amount.toFixed(2),
                    },
                    description: `Luma Cloud Credits - $${amount.toFixed(2)}`,
                }],
            }),
        });

        if (!res.ok) {
            const err = await res.text();
            app.log.error(`PayPal create order failed: ${err}`);
            return reply.status(502).send({ error: 'Failed to create payment order' });
        }

        const order = await res.json();
        return { orderId: order.id };
    });

    // Capture PayPal order after user approval
    app.post('/api/payments/capture-order', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }

        if (!PAYPAL_CLIENT_ID || !PAYPAL_CLIENT_SECRET) {
            return reply.status(503).send({ error: 'Payment service not configured' });
        }

        const { orderId } = request.body || {};

        if (!orderId || typeof orderId !== 'string') {
            return reply.status(400).send({ error: 'orderId is required' });
        }

        // Sanitize orderId to prevent injection in LIKE pattern
        if (!/^[A-Za-z0-9]+$/.test(orderId)) {
            return reply.status(400).send({ error: 'Invalid orderId format' });
        }

        const accessToken = await getPayPalAccessToken();

        const res = await fetch(`${PAYPAL_BASE_URL}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
            },
        });

        if (!res.ok) {
            const err = await res.text();
            app.log.error(`PayPal capture failed: ${err}`);
            return reply.status(502).send({ error: 'Failed to capture payment' });
        }

        const capture = await res.json();

        if (capture.status !== 'COMPLETED') {
            return reply.status(400).send({ error: `Payment not completed. Status: ${capture.status}` });
        }

        // Extract the captured amount from PayPal's response (server-side verification)
        const capturedAmount = parseFloat(
            capture.purchase_units[0].payments.captures[0].amount.value
        );

        if (isNaN(capturedAmount) || capturedAmount <= 0) {
            app.log.error(`Invalid captured amount from PayPal: ${capturedAmount}`);
            return reply.status(500).send({ error: 'Invalid payment amount' });
        }

        // Validate captured amount against allowed tiers
        if (!ALLOWED_AMOUNTS.includes(capturedAmount)) {
            app.log.error(`Captured amount ${capturedAmount} not in allowed tiers`);
            return reply.status(400).send({ error: 'Payment amount does not match any credit tier' });
        }

        // Atomic: idempotency check + credit update in one transaction
        const description = `PayPal order ${orderId} - $${capturedAmount.toFixed(2)}`;
        try {
            const result = await sql.begin(async (tx) => {
                // Lock user row and check for duplicate in one transaction
                const [existing] = await tx`
                    SELECT id FROM credit_transactions
                    WHERE description = ${description}
                    FOR UPDATE
                `;
                if (existing) {
                    const [user] = await tx`SELECT credits FROM users WHERE id = ${request.userId}`;
                    return { newBalance: parseFloat(user.credits), alreadyCaptured: true };
                }

                const [user] = await tx`
                    UPDATE users SET credits = credits + ${capturedAmount}
                    WHERE id = ${request.userId}
                    RETURNING credits
                `;
                const newBalance = parseFloat(user.credits);

                await tx`
                    INSERT INTO credit_transactions (user_id, type, amount, balance_after, description)
                    VALUES (${request.userId}, 'purchase', ${capturedAmount}, ${newBalance}, ${description})
                `;

                return { newBalance, alreadyCaptured: false };
            });

            return { success: true, newBalance: result.newBalance, alreadyCaptured: result.alreadyCaptured };
        } catch (err) {
            app.log.error(`Failed to credit user: ${err.message}`);
            return reply.status(500).send({ error: 'Failed to process payment' });
        }
    });
}
