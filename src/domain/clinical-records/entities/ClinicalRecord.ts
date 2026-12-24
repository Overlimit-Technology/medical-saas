export type ClinicalRecordField = {
  id: string;
  label: string;
  fieldType: string;
  position: number;
  isRequired: boolean;
  options: string | null;
};

export type ClinicalRecordValue = {
  id: string;
  fieldId: string;
  value: string;
  field: ClinicalRecordField;
};

export type ClinicalRecord = {
  id: string;
  /** Solo la edita quien la escribió. */
  canEdit?: boolean;
  /** Área de salud mental si es reservada para quien mira: se ve que existe, no lo que dice. */
  reserved?: string | null;
  createdAt: string;
  updatedAt: string;
  template: { id: string; name: string; includeLogo?: boolean };
  doctor: {
    id: string;
    profile?: { firstName: string; lastName: string; signatureUrl?: string | null } | null;
  };
  values: ClinicalRecordValue[];
};
