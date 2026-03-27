import sql from '../db/index.js';

export default async function creditRoutes(app) {

    // ── Get credit balance ──
    app.get('/api/credits/balance', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }

        const [user] = await sql`SELECT credits FROM users WHERE id = ${request.userId}`;
        return { credits: user.credits };
    });

    // ── Get transaction history ──
    app.get('/api/credits/transactions', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }

        const limit = Math.min(parseInt(request.query.limit) || 50, 100);
        const offset = parseInt(request.query.offset) || 0;

        const transactions = await sql`
            SELECT id, amount, balance_after, description, created_at
            FROM credit_transactions
            WHERE user_id = ${request.userId}
            ORDER BY created_at DESC
            LIMIT ${limit} OFFSET ${offset}
        `;

        return { transactions };
    });

    // ── Admin: adjust credits ──
    app.post('/api/admin/credits', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }

        if (!request.user.is_admin) {
            return reply.status(403).send({ error: 'Admin only' });
        }

        const { user_id, amount, description } = request.body || {};
        if (!user_id || amount === undefined || amount === null) {
            return reply.status(400).send({ error: 'user_id and amount are required' });
        }

        const parsedAmount = Number(amount);
        if (!Number.isInteger(parsedAmount) || parsedAmount === 0 || Math.abs(parsedAmount) > 10000) {
            return reply.status(400).send({ error: 'amount must be a non-zero integer between -10000 and 10000' });
        }

        const [updated] = await sql`
            UPDATE users
            SET credits = credits + ${parsedAmount}
            WHERE id = ${user_id}
            RETURNING credits
        `;

        if (!updated) {
            return reply.status(404).send({ error: 'User not found' });
        }

        await sql`
            INSERT INTO credit_transactions (user_id, amount, balance_after, description)
            VALUES (${user_id}, ${parsedAmount}, ${updated.credits}, ${description || 'Admin adjustment'})
        `;

        return { credits: updated.credits };
    });
}
