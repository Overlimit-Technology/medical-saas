-- Flujos en lienzo con ramas (D-177). Aditiva.
ALTER TABLE "CrmFlow" ADD COLUMN "graph" JSONB;
ALTER TABLE "CrmFlowRun" ADD COLUMN "nodeId" TEXT;
