#include "bridge/schema_registry.hpp"

namespace violet::editor
{
namespace
{
const char* property_kind_to_string(property_kind kind)
{
    switch (kind)
    {
    case property_kind::BOOL:
        return "bool";
    case property_kind::INT:
        return "int";
    case property_kind::FLOAT:
        return "float";
    case property_kind::VEC3:
        return "vec3";
    case property_kind::COLOR3:
        return "color3";
    case property_kind::ENUM:
        return "enum";
    case property_kind::STRING:
        return "string";
    }
    return "string";
}
} // namespace

violet::dictionary serialize_component_schema(const component_schema& schema)
{
    violet::dictionary properties = violet::dictionary::array();

    for (const auto& prop : schema.properties)
    {
        violet::dictionary item = {
            {"key", prop.key},
            {"label", prop.label},
            {"kind", property_kind_to_string(prop.kind)},
            {"value", prop.value},
            {"readOnly", prop.read_only},
        };

        if (prop.min.has_value())
        {
            item["min"] = *prop.min;
        }
        if (prop.max.has_value())
        {
            item["max"] = *prop.max;
        }
        if (prop.step.has_value())
        {
            item["step"] = *prop.step;
        }
        if (!prop.options.empty())
        {
            item["options"] = prop.options;
        }
        if (prop.hdr)
        {
            item["hdr"] = true;
        }

        properties.push_back(std::move(item));
    }

    return {
        {"component", schema.component},
        {"label", schema.label},
        {"properties", std::move(properties)},
    };
}
} // namespace violet::editor
