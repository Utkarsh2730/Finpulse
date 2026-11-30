const seed = require('../code/server/seed.js');
const db = require('../code/server/db.js');
const app = require('../code/server/index.js');

let seeded = null;

async function seedIfEmpty() {
  await db.ready;
  const company = await db.get('SELECT id FROM companies LIMIT 1');
  if (!company) {
    await seed();
  }
}

module.exports = async function (req, res) {
  if (!seeded) {
    seeded = seedIfEmpty().catch(function (error) {
      seeded = null;
      console.error(error);
    });
  }
  await seeded;
  return app(req, res);
};
