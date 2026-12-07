const { endpointContract } = require('../../test-support/graphql-endpoint.cjs');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { buildSchema, graphql } = require('graphql');

endpointContract(__dirname, {
  "resolvers": {
    "resolvers/patient/patient-resolver.js": "patient",
    "resolvers/medical/medical-resolver.js": "medical"
  },
  "userProfile": true,
  "endpoints": [
    {
      "init": "initPatientEMRGraphQL",
      "route": "/emr/patient",
      "role": "patient",
      "privateResponse": true,
      "resolver": "patient",
      "rejectEmpty": true
    },
    {
      "init": "initMedicalEMRGraphQL",
      "route": "/emr/medical",
      "role": "medical",
      "resolver": "medical",
      "rejectEmpty": true,
      "nullUser": true
    }
  ]
});

test('the EMR schema accepts and returns hospitalization reasons without an admission date', async () => {
  const schema = buildSchema(readFileSync(join(__dirname, 'schema.graphql'), 'utf8'));
  const result = await graphql({
    schema,
    source: `mutation {
      createHospitalizationProfile(input: { hospitalizations: [
        { conditionId: "1" }, { conditionId: "2", admissionDate: null, dischargeDate: "2025-02-08" }
      ] }) {
        hospitalizations { conditionId admissionDate dischargeDate }
      }
    }`,
    rootValue: {
      createHospitalizationProfile: ({ input }) => ({ hospitalizations: input.hospitalizations }),
    },
  });
  expect(result.errors).toBeUndefined();
  expect(result.data.createHospitalizationProfile.hospitalizations).toEqual([
    { conditionId: '1', admissionDate: null, dischargeDate: null },
    { conditionId: '2', admissionDate: null, dischargeDate: '2025-02-08' },
  ]);
});

test('the EMR schema accepts and returns surgery and dental procedure selections without dates', async () => {
  const schema = buildSchema(readFileSync(join(__dirname, 'schema.graphql'), 'utf8'));
  const result = await graphql({
    schema,
    source: `mutation {
      createOperationProfile(input: { operations: [
        { procedureId: "1" }, { procedureId: "2", operationDate: null }
      ] }) { operations { procedureId operationDate } }
      createDentalProcedureProfile(input: { procedures: [
        { procedureTypeId: "3" }, { procedureTypeId: "4", procedureDate: null, procedureMonth: null }
      ] }) { procedures { procedureTypeId procedureDate procedureMonth } }
    }`,
    rootValue: {
      createOperationProfile: ({ input }) => ({ operations: input.operations }),
      createDentalProcedureProfile: ({ input }) => ({ procedures: input.procedures }),
    },
  });
  expect(result.errors).toBeUndefined();
  expect(result.data).toEqual({
    createOperationProfile: { operations: [
      { procedureId: '1', operationDate: null },
      { procedureId: '2', operationDate: null },
    ] },
    createDentalProcedureProfile: { procedures: [
      { procedureTypeId: '3', procedureDate: null, procedureMonth: null },
      { procedureTypeId: '4', procedureDate: null, procedureMonth: null },
    ] },
  });
});
