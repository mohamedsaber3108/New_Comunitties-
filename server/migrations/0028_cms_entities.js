// 0028_cms_entities
// Programs, rooms and partners become real rows (CmsPrograms, CmsRooms,
// CmsPartners) so admins can create, edit, publish and delete them, and each
// gets a public detail page. The static items are seeded as published rows, so
// the public pages look the same on day one. Organizations get a public slug
// (backfilled here). Additive and idempotent: tables are created only when
// missing, the seed never overwrites an existing slug, and nothing is dropped.
import { CmsProgram, CmsRoom, CmsPartner, HubContentVersion, Organization, organizationSlug } from "../db.js";
import { seedCmsEntities } from "../cms.js";

export const name = "0028_cms_entities";

export async function up(qi, Sequelize, t) {
  await CmsProgram.sync();
  await CmsRoom.sync();
  await CmsPartner.sync();

  const cols = await qi.describeTable("Organizations");
  if (!cols.slug) {
    await qi.addColumn("Organizations", "slug", { type: Sequelize.STRING(120), allowNull: true }, { transaction: t });
    await qi.addIndex("Organizations", ["slug"], { unique: true, name: "organizations_slug_unique", transaction: t });
  }
  const rows = await Organization.findAll({ where: { slug: null }, attributes: ["id", "name"], transaction: t });
  for (const o of rows) await Organization.update({ slug: organizationSlug(o.name, o.id) }, { where: { id: o.id }, transaction: t, hooks: false });

  // The text the site shows today: the published hub-content version when there is one, else the built-in text.
  let hubData = null;
  try {
    const row = await HubContentVersion.findOne({ where: { status: "published" }, order: [["version", "DESC"]], transaction: t });
    if (row) hubData = JSON.parse(row.data);
  } catch {
    hubData = null;
  }
  await seedCmsEntities({ CmsProgram, CmsRoom, CmsPartner }, { hubData, transaction: t });
}

export async function down(qi) {
  await qi.dropTable("CmsPrograms");
  await qi.dropTable("CmsRooms");
  await qi.dropTable("CmsPartners");
  // Organizations.slug is left in place: it is harmless and dropping a column is not safe on every dialect.
}
