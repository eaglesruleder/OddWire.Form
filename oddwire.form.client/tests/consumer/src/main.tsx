import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ControlForm } from 'oddwire.form.client';
import 'oddwire.form.client/styles.css';

import { db, form, instance, models } from './hostData';

export function Character()
{
    const [character, setCharacter] = useState(instance);

    return <ControlForm form={form} instance={character} onChange={setCharacter} db={db} models={models} />;
}

createRoot(document.getElementById('root')!).render(<Character />);
