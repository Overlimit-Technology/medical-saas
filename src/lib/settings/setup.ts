/** «Deja lista tu clínica»: cada paso se marca solo, cuando el dato ya existe. */
export type SetupFacts = {
  hasLogo: boolean;
  hasContact: boolean;
  boxes: number;
  pricedTreatments: number;
  professionals: number;
  bookingEnabled: boolean;
  whatsappConnected: boolean;
  hasAppointments: boolean;
};

export type SetupStep = { id: string; title: string; why: string; href: string; done: boolean };

export function setupSteps(f: SetupFacts): SetupStep[] {
  return [
    { id: "clinic", title: "Pon tu logo y tus datos", why: "Salen en los correos y en el portal.", href: "/configuracion/personalizacion", done: f.hasLogo && f.hasContact },
    { id: "boxes", title: "Agrega tus boxes", why: "Para saber dónde se atiende.", href: "/configuracion/boxes", done: f.boxes > 0 },
    { id: "treatments", title: "Anota qué ofreces y cuánto cuesta", why: "Así el cobro sale con el precio puesto.", href: "/configuracion/tratamientos", done: f.pricedTreatments > 0 },
    { id: "team", title: "Invita a tus profesionales", why: "Cada uno tendrá su propia agenda.", href: "/equipo", done: f.professionals > 0 },
    { id: "booking", title: "Activa la reserva por internet", why: "Tus pacientes toman hora solos.", href: "/configuracion/reserva", done: f.bookingEnabled },
    { id: "whatsapp", title: "Conecta tu WhatsApp", why: "Para recordar las citas y responder desde aquí.", href: "/configuracion/conexiones", done: f.whatsappConnected },
    { id: "appointment", title: "Agenda tu primera cita", why: "Y ya estás funcionando.", href: "/agenda", done: f.hasAppointments },
  ];
}
