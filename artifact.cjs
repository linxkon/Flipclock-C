const [major, minor] = require('./package.json').version.split('.')
module.exports = `dist/FlipClock-V${major}.${minor}.html`
