import ContactContent from './ContactContent';

// Read on the server so the form is not even rendered while it is closed.
// Default-closed: the form only comes back when CONTACT_FORM_ENABLED is
// explicitly set to "true" in the hosting environment.
export default function ContactPage() {
    const formOpen = process.env.CONTACT_FORM_ENABLED === 'true';
    return <ContactContent formOpen={formOpen} />;
}
