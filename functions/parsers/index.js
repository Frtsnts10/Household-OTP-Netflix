// One parser per service. To support another service, add a module with the same
// shape as ./netflix.js ({ service, matches(from), parse(message) }) to this list.
const parsers = [require("./netflix")];

// The parser for a sender ({ fromAddress, fromName }), or undefined if no service matches.
function findParser(from) {
    return parsers.find(parser => parser.matches(from));
}

module.exports = { parsers, findParser };
