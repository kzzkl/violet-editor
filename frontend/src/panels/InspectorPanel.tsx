import React from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { CollapsibleSection, SchemaPropertyRow } from '@/components/controls/PropertyControls';
import { useEditorStore } from '@/stores/editorStore';

export const InspectorPanel: React.FC = () => {
  const selectedEntityId = useEditorStore((s) => s.selectedEntityId);
  const components = useEditorStore((s) => s.inspectedComponents);
  const setEntityProperty = useEditorStore((s) => s.setEntityProperty);

  if (selectedEntityId === null) {
    return (
      <div className="flex flex-col items-center justify-center w-full h-full bg-[#1b1b21] text-zinc-500 gap-2">
        <SlidersHorizontal className="w-6 h-6 opacity-50" />
        <span className="text-xs">Select an entity in Hierarchy</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col w-full h-full bg-[#1b1b21]">
      <div className="flex items-center justify-between px-3 py-2 border-b border-zinc-800 bg-[#17171d]">
        <span className="text-xs font-semibold text-zinc-200">Entity #{selectedEntityId}</span>
        <span className="text-[10px] font-mono text-zinc-500">
          {components.length} components
        </span>
      </div>

      <div className="flex-1 overflow-y-auto">
        {components.map((comp) => (
          <CollapsibleSection key={comp.component} title={comp.label}>
            {comp.properties.map((prop) => (
              <SchemaPropertyRow
                key={prop.key}
                prop={prop}
                onChange={(val) => void setEntityProperty(comp.component, prop.key, val)}
              />
            ))}
          </CollapsibleSection>
        ))}
      </div>
    </div>
  );
};
