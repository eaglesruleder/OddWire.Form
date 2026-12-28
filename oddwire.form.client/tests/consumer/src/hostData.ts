import type { FormDefinition, FormInstance, LookupTable, ModelMap } from 'oddwire.form.client';

// Everything here belongs to the consuming app: the package ships no forms, tables or models of its own.
export const form: FormDefinition =
    {formId: 'consumer-character'
    ,controls: [
        { type: 'text', param: 'name', label: 'Name' },
        { type: 'dropdown', param: 'rank', label: 'Rank', dbOptions: { table: 'Rank', valueParam: 'id', labelParam: 'title' } },
        { type: 'model', param: 'home', src: 'consumer.home' }
        ]
    };

export const db: Record<string, LookupTable> =
    {Rank:
        {tableName: 'Rank'
        ,schema: [{ type: 'text', param: 'id' }, { type: 'text', param: 'title' }]
        ,rows: [{ id: 'g', title: 'Guard' }, { id: 'c', title: 'Captain' }]
        }
    };

export const models: ModelMap = { 'consumer.home': { modelId: 'consumer.home', controls: [{ type: 'text', param: 'town', label: 'Town' }] } };

export const instance: FormInstance =
    {instanceId: 'consumer:villager'
    ,controls: [{ param: 'name', value: 'Villager' }, { param: 'rank', value: 'g' }, { param: 'home', value: { controls: [{ param: 'town', value: 'Oakhurst' }] } }]
    };
