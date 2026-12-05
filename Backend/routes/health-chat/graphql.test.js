const { endpointContract } = require('../../test-support/graphql-endpoint.cjs');
const fs = require('fs');
const path = require('path');
const { buildSchema, parse, validate } = require('graphql');

endpointContract(__dirname, {
  "resolvers": {
    "resolvers/patient/patient-resolver.js": "patient",
    "resolvers/medical/medical-resolver.js": "medical"
  },
  "endpoints": [
    {
      "init": "initPatientHealthChatGraphQL",
      "route": "/healthchat/patient",
      "role": "patient",
      "resolver": "patient",
      "rejectEmpty": true,
      "credentials": true
    },
    {
      "init": "initMedicalHealthChatGraphQL",
      "route": "/healthchat/medical",
      "role": "medical",
      "resolver": "medical",
      "rejectEmpty": true,
      "credentials": true
    }
  ]
});

test('deployed root query exposes cursor arguments used by patient and staff clients', () => {
  const schema = buildSchema(fs.readFileSync(path.join(__dirname, 'schema.graphql'), 'utf8'));
  const queryFields = schema.getQueryType().getFields();

  expect(queryFields.getTicketMessages.args.map(({ name }) => name)).toContain('before');
  expect(queryFields.getMessages.args.map(({ name }) => name)).toContain('before');
  expect(schema.getType('ChatParticipant').getFields().identifier.type.toString()).toBe('String');
  expect(schema.getType('SendMessageInput').getFields().clientRequestId).toBeDefined();
  const operations = parse(`
    query PatientHistory($chatId: ID!, $before: String) {
      getTicketMessages(chatId: $chatId, before: $before) { id cursor }
    }
    query StaffHistory($chatId: ID!, $before: String) {
      getMessages(chatId: $chatId, before: $before) { id cursor }
    }
    mutation SendWithRetryKey($input: SendMessageInput!) {
      sendPatientMessage(input: $input) { success }
    }
  `);
  expect(validate(schema, operations)).toEqual([]);
});
