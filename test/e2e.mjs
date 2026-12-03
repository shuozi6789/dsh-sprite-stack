import { carve } from '../index.js'

const sheet = process.argv[2]
if (!sheet) {
  console.error('usage: node test/e2e.mjs <four-view.png> [out.png]')
  process.exit(1)
}
const out = process.argv[3] || sheet.replace(/\.png$/i, '_slices.png')
const result = await carve({ sheet, out, slices: 24 }, { pythonPath: '', maxSlices: 96 }, undefined)
console.log(JSON.stringify(result, null, 2))
if (result.status !== 'completed') process.exit(1)
