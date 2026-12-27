#pragma once

#include "common/dictionary.hpp"
#include <optional>
#include <string>
#include <vector>

namespace violet::editor
{
enum class property_kind
{
    BOOL,
    INT,
    FLOAT,
    VEC3,
    COLOR3,
    ENUM,
    STRING,
};

struct property_desc
{
    std::string key;
    std::string label;
    property_kind kind{property_kind::FLOAT};
    violet::dictionary value;

    std::optional<double> min;
    std::optional<double> max;
    std::optional<double> step;
    std::vector<std::string> options;
    bool hdr{false};
    bool read_only{false};
};

struct component_schema
{
    std::string component;
    std::string label;
    std::vector<property_desc> properties;
};

violet::dictionary serialize_component_schema(const component_schema& schema);
} // namespace violet::editor
