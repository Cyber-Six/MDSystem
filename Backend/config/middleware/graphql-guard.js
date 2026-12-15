const { graphqlHTTP } = require('express-graphql');
const { GraphQLError, Kind } = require('graphql');
const { rateLimitIP } = require('../redis');

function boundedOperation(context) {
  return {
    OperationDefinition(operation) {
      let remaining = 250;
      function fits(selectionSet, depth, activeFragments) {
        if (!selectionSet) return true;
        if (depth > 14) return false;
        return selectionSet.selections.every(selection => {
          if (--remaining < 0) return false;
          if (selection.kind === Kind.FRAGMENT_SPREAD) {
            const name = selection.name.value;
            if (activeFragments.has(name)) return false;
            const fragment = context.getFragment(name);
            if (!fragment) return false;
            activeFragments.add(name);
            const allowed = fits(fragment.selectionSet, depth, activeFragments);
            activeFragments.delete(name);
            return allowed;
          }
          return fits(selection.selectionSet, depth + (selection.kind === Kind.FIELD ? 1 : 0), activeFragments);
        });
      }
      if (!fits(operation.selectionSet, 1, new Set())) {
        context.reportError(new GraphQLError('This operation exceeds the query limits.', [operation]));
      }
    },
  };
}

function protectedGraphQL(optionsFactory) {
  const handler = graphqlHTTP(async (req, res, params) => {
    const options = await optionsFactory(req, res, params);
    return {
      ...options,
      graphiql: process.env.NODE_ENV !== 'production' && options.graphiql,
      validationRules: [...(options.validationRules || []), boundedOperation],
    };
  });

  return async (req, res, next) => {
    const identity = String(req.user?.id || req.ip);
    if (await rateLimitIP(identity, req.user ? 'graphql-account' : 'graphql-anonymous', req.user ? 120 : 30, 60)) {
      return res.status(429).set('Retry-After', '60').json({ error: 'RATE_LIMITED', retryAfterSeconds: 60 });
    }
    return handler(req, res, next);
  };
}

module.exports = { graphqlHTTP: protectedGraphQL, boundedOperation };
