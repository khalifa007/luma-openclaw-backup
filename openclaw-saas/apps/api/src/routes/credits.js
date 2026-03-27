import { sql } from '../db/index.js';
import { requireAdmin } from './auth.js';
import { getImageSpec } from '../config/image-registry.js';

export async function creditRoutes(app) {

    // Get current credits balance and info
    app.get('/api/credits', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }

        const [user] = await sql`
            SELECT credits FROM users WHERE id = ${request.userId}
        `;

        const runningByType = await sql`
            SELECT image_type, COUNT(*)::int as count FROM instances
            WHERE user_id = ${request.userId} AND status = 'running'
            GROUP BY image_type
        `;

        let totalCostPerHour = 0;
        let runningInstances = 0;
        for (const row of runningByType) {
            const rate = getImageSpec(row.image_type)?.costPerHour ?? 0.02;
            totalCostPerHour += rate * row.count;
            runningInstances += row.count;
        }

        const credits = parseFloat(user.credits);
        const estimatedHoursRemaining = totalCostPerHour > 0
            ? credits / totalCostPerHour
            : null;

        return {
            credits,
            costPerHour: totalCostPerHour,
            estimatedHoursRemaining: estimatedHoursRemaining !== null ? Math.max(0, estimatedHoursRemaining) : null,
            runningInstances,
        };
    });

    // Get transaction history
    app.get('/api/credits/transactions', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }

        const limit = Math.min(parseInt(request.query.limit) || 20, 100);
        const offset = parseInt(request.query.offset) || 0;

        const transactions = await sql`
            SELECT ct.id, ct.type, ct.amount, ct.balance_after, ct.description, ct.created_at,
                   i.name as instance_name
            FROM credit_transactions ct
            LEFT JOIN instances i ON ct.instance_id = i.id
            WHERE ct.user_id = ${request.userId}
            ORDER BY ct.created_at DESC
            LIMIT ${limit} OFFSET ${offset}
        `;

        return {
            transactions: transactions.map(t => ({
                ...t,
                amount: parseFloat(t.amount),
                balance_after: parseFloat(t.balance_after),
            })),
        };
    });

    // Admin: Add credits to a user
    app.post('/api/admin/credits', async (request, reply) => {
        // Require admin authentication
        await requireAdmin(request, reply);
        if (reply.sent) return;

        const { userId, amount, description } = request.body;

        if (!userId || amount === undefined) {
            return reply.status(400).send({ error: 'userId and amount are required' });
        }

        const parsedAmount = parseFloat(amount);
        if (isNaN(parsedAmount) || parsedAmount === 0) {
            return reply.status(400).send({ error: 'amount must be a non-zero number' });
        }

        const [user] = await sql`
            UPDATE users SET credits = credits + ${parsedAmount}
            WHERE id = ${userId}
            RETURNING credits
        `;

        if (!user) {
            return reply.status(404).send({ error: 'User not found' });
        }

        const newBalance = parseFloat(user.credits);

        await sql`
            INSERT INTO credit_transactions (user_id, type, amount, balance_after, description)
            VALUES (${userId}, 'topup', ${parsedAmount}, ${newBalance}, ${description || 'Admin credit adjustment'})
        `;

        return { newBalance };
    });
}
