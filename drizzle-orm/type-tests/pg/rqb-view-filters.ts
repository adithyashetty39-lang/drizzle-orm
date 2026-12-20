import pg from 'pg';
import { Expect } from 'type-tests/utils.ts';
import { drizzle } from '~/node-postgres/index.ts';
import { boolean, integer, pgTable, pgView, text } from '~/pg-core/index.ts';
import { defineRelations } from '~/relations.ts';
import { eq, sql } from '~/sql/index.ts';
import type { Equal } from '~/utils.ts';

// https://github.com/drizzle-team/drizzle-orm/issues/6820

const users = pgTable('users', {
	id: integer().primaryKey(),
	name: text().notNull(),
	active: boolean().notNull(),
});

const orders = pgTable('orders', {
	id: integer().primaryKey(),
	userId: integer().notNull(),
	total: integer().notNull(),
});

const userStats = pgView('user_stats').as((qb) =>
	qb
		.select({
			id: users.id,
			name: users.name,
			orderCount: sql<number>`(select count(*)::int from ${orders} where ${eq(orders.userId, users.id)})`.as(
				'order_count',
			),
			displayName: sql<string>`upper(${users.name})`.as('display_name'),
		})
		.from(users)
);

const standaloneUserStats = pgView('standalone_user_stats').as((qb) =>
	qb
		.select({
			id: users.id,
			orderCount: sql<number>`(select count(*)::int from ${orders} where ${eq(orders.userId, users.id)})`.as(
				'order_count',
			),
			displayName: sql<string>`upper(${users.name})`.as('display_name'),
		})
		.from(users)
);

const relations = defineRelations({ users, orders, userStats, standaloneUserStats }, (r) => ({
	userStats: {
		orders: r.many.orders({ from: r.userStats.id, to: r.orders.userId }),
	},
	users: {
		activeStats: r.many.standaloneUserStats({
			from: r.users.id,
			to: r.standaloneUserStats.id,
			where: { orderCount: { gte: 1 } },
		}),
	},
}));

const db = drizzle({ client: new pg.Client(), relations });

{
	const rows = await db.query.userStats.findMany({
		where: {
			name: 'Ada',
			orderCount: 3,
			displayName: 'ADA',
		},
	});
	Expect<Equal<typeof rows[number]['orderCount'], number>>;
	Expect<Equal<typeof rows[number]['displayName'], string>>;

	await db.query.userStats.findMany({
		where: {
			orderCount: { gt: 1, lte: 10 },
			displayName: { like: 'A%' },
		},
	});

	await db.query.userStats.findMany({
		where: {
			// @ts-expect-error number field rejects string bare value
			orderCount: 'not a number',
		},
	});

	await db.query.userStats.findMany({
		where: {
			// @ts-expect-error number field rejects string operator value
			orderCount: { gt: 'not a number' },
		},
	});

	await db.query.userStats.findMany({
		where: {
			// @ts-expect-error string field rejects number bare value
			displayName: 123,
		},
	});
}

// View without relations uses TableFilter / TableFilterColumns
{
	await db.query.standaloneUserStats.findMany({
		where: {
			orderCount: 3,
			displayName: 'ADA',
		},
	});

	await db.query.standaloneUserStats.findMany({
		where: {
			orderCount: { gte: 1 },
			displayName: { ilike: 'a%' },
		},
	});

	await db.query.standaloneUserStats.findMany({
		where: {
			// @ts-expect-error number field rejects string operator value
			orderCount: { gt: 'not a number' },
		},
	});

	await db.query.standaloneUserStats.findMany({
		where: {
			// @ts-expect-error string field rejects number bare value
			displayName: 123,
		},
	});
}
